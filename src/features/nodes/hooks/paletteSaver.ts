import type { PaletteDraft } from "@/features/nodes/model/metricColors";

/** 停手这么久才落库：取色器拖动时每秒会产生几十次改动。 */
const SAVE_DEBOUNCE_MS = 500;

export interface PaletteSaverOptions {
  save: (palette: PaletteDraft) => Promise<unknown>;
  onSaved: (palette: PaletteDraft) => void;
  onError: () => void;
  /** 一轮保存全部结束：settled 表示最后一笔成功且没有新的改动在等。 */
  onIdle: (result: { settled: boolean; savedAny: boolean }) => void;
}

export interface PaletteSaver {
  schedule: (palette: PaletteDraft) => void;
  /** 立刻保存还在防抖窗口里的草稿。返回是否还有保存在途。 */
  flush: () => boolean;
}

/** 防抖 + 串行保存：在飞期间只保留最新一笔，避免旧请求后到把新配色冲掉。 */
export function createPaletteSaver({
  save,
  onSaved,
  onError,
  onIdle,
}: PaletteSaverOptions): PaletteSaver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: PaletteDraft | null = null;
  let queued: PaletteDraft | null = null;
  let inFlight = false;

  const saveOnce = async (palette: PaletteDraft): Promise<boolean> => {
    try {
      await save(palette);
      onSaved(palette);
      return true;
    } catch {
      onError();
      return false;
    }
  };

  const run = async (palette: PaletteDraft) => {
    if (inFlight) {
      queued = palette;
      return;
    }
    inFlight = true;
    let ok = false;
    let savedAny = false;
    let next: PaletteDraft | null = palette;
    while (next) {
      queued = null;
      ok = await saveOnce(next);
      savedAny ||= ok;
      next = queued;
    }
    inFlight = false;
    onIdle({ settled: ok && pending == null, savedAny });
  };

  const flush = () => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) {
      const palette = pending;
      pending = null;
      void run(palette);
    }
    return inFlight;
  };

  const schedule = (palette: PaletteDraft) => {
    if (timer != null) {
      clearTimeout(timer);
    }
    pending = palette;
    timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
  };

  return { schedule, flush };
}
