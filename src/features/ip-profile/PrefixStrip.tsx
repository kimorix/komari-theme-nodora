import { segmentPositionInPrefix } from "./ipProfileSegment";

/** 段数不多时逐段画块，太多时改画连续轨道。 */
const MAX_BLOCKS = 32;
/** 轨道上本段的最小宽度（%），再窄就看不见了。 */
const MIN_MARK_PERCENT = 1.6;
const IPV4_PREFIX_RE = /^\d{1,3}(?:\.\d{1,3}){3}\/(\d{1,2})$/;

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function StripTrack({ index, total }: { index: number; total: number }) {
  if (total <= MAX_BLOCKS) {
    return (
      <div className="ip-seg-strip-track" aria-hidden>
        {Array.from({ length: total }, (_, block) => (
          <span key={block} data-self={block === index ? "true" : undefined} />
        ))}
      </div>
    );
  }
  const width = Math.max(100 / total, MIN_MARK_PERCENT);
  const left = Math.min((index / total) * 100, 100 - width);
  return (
    <div className="ip-seg-strip-track" aria-hidden>
      <i style={{ left: `${left}%`, width: `${width}%` }} />
    </div>
  );
}

/**
 * 宣告前缀条带：一条细轨代表整个宣告前缀，亮起的一小段是本 /24 所在位置。
 * 前缀本身就是 /24 或更细时不画（网格已经说明一切）。
 * 网格永远按 /24 画：宣告前缀 ≠24 时加一句越界提示，免得把局部当成全部——
 * 前缀比 /24 粗（/20）时当前只显示其中一个 /24；比 /24 细（/25）时网格一半地址
 * 在宣告前缀之外。只加提示，不改网格本身的 /24 结构。
 */
export function PrefixStrip({ prefix, ip }: { prefix: string | null; ip: string }) {
  const prefixLength = Number(IPV4_PREFIX_RE.exec(prefix?.trim() ?? "")?.[1] ?? 24);
  if (prefixLength === 24 || prefixLength > 32) {
    return null;
  }
  if (prefixLength > 24) {
    // /25 及更细：网格 256 格里只有 2^(24-长度) 比例的地址落在宣告前缀内（/25 是 128 个）。
    const inside = 256 / 2 ** (prefixLength - 24);
    return (
      <div className="ip-seg-strip" role="note">
        <p className="ip-seg-strip-note">
          宣告前缀 /{prefixLength} 比 /24 更细：网格仅 {inside} 个地址在宣告前缀之内，其余地址超出宣告范围
        </p>
      </div>
    );
  }
  const position = segmentPositionInPrefix(prefix, ip);
  const total = 2 ** (24 - prefixLength);
  const order = position ? formatCount(position.index + 1) : "?";
  return (
    <div
      className="ip-seg-strip"
      role="note"
      aria-label={`本 /24 位于宣告前缀 ${prefix} 的第 ${order} 段，共 ${total} 段`}
    >
      {position ? <StripTrack index={position.index} total={position.total} /> : null}
      <div className="ip-seg-strip-meta">
        <span>本 /24 在宣告前缀中的位置</span>
        <span>
          第 {order} / {formatCount(total)} 个 /24
        </span>
      </div>
      <p className="ip-seg-strip-note">
        宣告前缀 /{prefixLength}，当前网格只显示其中一个 /24（共 {formatCount(total)} 个 /24）
      </p>
    </div>
  );
}
