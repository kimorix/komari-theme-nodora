import * as React from "react";
import type { CSSProperties } from "react";
import { findOsConfig } from "@/utils/osInfo";

export const OsLogo = React.memo(function OsLogo({
  value,
  size = 18,
  decorative = false,
}: {
  value?: string | null;
  size?: number;
  /**
   * 装饰性用法：图标后紧跟相同的系统名文本（或包在 aria-hidden / 已有 aria-label
   * 的链接里）时置 true，alt 置空、读屏只读相邻文本，不重复宣告。图标是唯一的
   * 系统信息载体时不传，保留 alt。
   */
  decorative?: boolean;
}) {
  // 未知/空系统不渲染图标（不用通用 Linux 图标占位）；图标加载失败同样隐藏，不回落通用图标。
  const config = findOsConfig(value);
  const [failedImage, setFailedImage] = React.useState<string | null>(null);
  if (!config || failedImage === config.image) {
    return null;
  }

  return (
    <img
      className="os-logo"
      src={config.image}
      alt={decorative ? "" : config.name}
      title={config.name}
      width={size}
      height={size}
      loading="lazy"
      draggable={false}
      onError={() => setFailedImage(config.image)}
      style={{ "--os-logo-size": `${size}px` } as CSSProperties}
    />
  );
});
