import { isAppearance } from "@/features/settings/themeSettings";
import type { Appearance } from "@/types/appearance";

/**
 * 外观偏好的本地存储键。以前用的是裸键 `appearance`,
 * 与同源其他主题/旧主题包共用同一 localStorage,别的主题写入会改掉本主题外观,
 * 反之亦然。现在统一加 `komaritheme:` 命名空间(与 `komaritheme:dark-depth`、
 * `komaritheme:bg` 等其他键一致,见 AGENTS.md)。
 */
export const APPEARANCE_STORAGE_KEY = "komaritheme:appearance";
/** 旧裸键:只读一次做迁移,不再写入。 */
export const LEGACY_APPEARANCE_STORAGE_KEY = "appearance";

/** 没有手动选过外观的访客看到的外观;index.html 的首帧脚本要保持一致。 */
const DEFAULT_APPEARANCE: Appearance = "dark";

interface StoredAppearance {
  appearance: Appearance;
  /** 用户是否显式选过外观(显式值优先于默认外观)。 */
  hasExplicitPreference: boolean;
  /** 本次读取是否从旧裸键迁移而来(已写回新键)。 */
  migratedFromLegacy: boolean;
}

function parseStoredAppearance(raw: string | null): Appearance | null {
  if (raw == null) {
    return null;
  }

  if (isAppearance(raw)) {
    return raw;
  }

  try {
    const parsed = JSON.parse(raw);
    return isAppearance(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readStorageItem(
  storage: Pick<Storage, "getItem">,
  key: string,
): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(
  storage: Pick<Storage, "setItem">,
  key: string,
  value: string,
) {
  try {
    storage.setItem(key, value);
  } catch {}
}

/**
 * 读外观偏好:先读新键,没有再读旧裸键并迁移写回新键(旧键保留,供旧版回退读取);
 * 都没有时用默认外观。写操作只写新键。
 */
export function readStoredAppearance(
  storage: Pick<Storage, "getItem" | "setItem">,
): StoredAppearance {
  const fromNewKey = parseStoredAppearance(
    readStorageItem(storage, APPEARANCE_STORAGE_KEY),
  );
  if (fromNewKey != null) {
    return {
      appearance: fromNewKey,
      hasExplicitPreference: true,
      migratedFromLegacy: false,
    };
  }
  const fromLegacyKey = parseStoredAppearance(
    readStorageItem(storage, LEGACY_APPEARANCE_STORAGE_KEY),
  );
  if (fromLegacyKey != null) {
    writeStorageItem(
      storage,
      APPEARANCE_STORAGE_KEY,
      JSON.stringify(fromLegacyKey),
    );
    return {
      appearance: fromLegacyKey,
      hasExplicitPreference: true,
      migratedFromLegacy: true,
    };
  }

  return {
    appearance: DEFAULT_APPEARANCE,
    hasExplicitPreference: false,
    migratedFromLegacy: false,
  };
}

/** 用户显式选择的外观只写新键,不再写旧裸键。 */
export function persistAppearance(
  storage: Pick<Storage, "setItem">,
  value: Appearance,
) {
  writeStorageItem(storage, APPEARANCE_STORAGE_KEY, JSON.stringify(value));
}
