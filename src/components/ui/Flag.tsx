import * as React from "react";
import { getDisplayRegionCode } from "@/utils/geo";

interface FlagProps {
  region?: string | null;
  size?: number;
  /**
   * 装饰性用法:图标后紧跟相同的地区码/国家名文本时置 true,alt 置空、读屏只读
   * 相邻文本,不重复宣告。图标是唯一的地区信息载体时不传,保留 alt。
   */
  decorative?: boolean;
}

export function Flag({ region, size = 14, decorative = false }: FlagProps) {
  const value = region?.trim() ?? "";
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

  if (!value) {
    return (
      <span
        aria-hidden
        className="inline-block rounded-flag shrink-0"
        style={{
          width: size + 8,
          height: size,
          background: "var(--border-subtle)",
        }}
      />
    );
  }

  const flagCode = getDisplayRegionCode(value);
  const src = `/assets/flags/${flagCode}.svg`;
  const alt = `地区旗帜: ${flagCode}`;

  if (failedSrc === src) {
    if (decorative) {
      return (
        <span
          aria-hidden
          className="inline-block rounded-flag shrink-0"
          style={{
            width: size + 8,
            height: size,
            background: "var(--border-subtle)",
          }}
        />
      );
    }
    return (
      <span
        role="img"
        aria-label={alt}
        className="inline-block rounded-flag shrink-0"
        title={alt}
        style={{
          width: size + 8,
          height: size,
          background: "var(--border-subtle)",
        }}
      />
    );
  }

  return (
    <span
      className="inline-flex items-center shrink-0"
      style={{
        width: size + 8,
        height: size,
        lineHeight: 0,
      }}
    >
      <img
        src={src}
        alt={decorative ? "" : alt}
        loading="lazy"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
        }}
        onError={() => setFailedSrc(src)}
      />
    </span>
  );
}
