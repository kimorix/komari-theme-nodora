const GIB = 1024 ** 3;

/**
 * 配置里的内存：系统上报的可用值总比标称少一点（8 GB 机器报 7.7 GB），
 * 误差在一成以内就写标称的整数，小内存照实写。
 */
export function formatCompactCapacity(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "—";
  }
  const gib = bytes / GIB;
  if (gib < 0.9) {
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  }
  const rounded = Math.ceil(gib);
  const nominal = (rounded - gib) / rounded <= 0.1 ? rounded : Number(gib.toFixed(1));
  return `${nominal} GB`;
}
