import * as React from "react";
import {
  SEGMENT_LETTER_LABELS,
  type SegmentCellKind,
  type SegmentCellLetter,
} from "./ipProfileSegment";
import type { RiskKind } from "./riskLists";

/** 图例顺序：□（空白干净格，占多数，放第一位）、p、T、B、A、R、×、!。 */
const LEGEND_LETTERS: SegmentCellLetter[] = ["□", "p", "T", "B", "A", "R", "×", "!"];
/** 图例里带风险字母的格子对应哪个风险表（拉取失败时该字母不显示、不计数）。 */
const LETTER_RISK_KIND: Record<SegmentCellLetter, RiskKind | null> = {
  "□": null,
  p: null,
  T: "tor",
  B: "malicious",
  A: "attacker",
  R: "reported",
  "×": null,
  "!": null,
};
/** 图例点开后的补充说明：标签本身（SEGMENT_LETTER_LABELS）太短，再补半句。 */
const LEGEND_TIP_DETAILS: Record<SegmentCellLetter, string> = {
  "□": "该地址无反向域名记录且无风险标记，是干净格",
  p: "该地址有反向域名记录；空白格表示无 PTR 且无风险（干净）",
  T: "该地址是 Tor 出口节点",
  B: "在 FireHOL Level 1 恶意名单中",
  A: "在 Blocklist.de 攻击名单中",
  R: "近 30 天内被 AbuseIPDB 举报过",
  "×": "保留地址：.0 是网络地址，.255 是广播地址",
  "!": "PTR 反查未返回结果，可点 C 段顶部的刷新图标重新检测",
};

/** 图例色块沿用格子的底色规则。 */
const LETTER_CELL_KIND: Partial<Record<SegmentCellLetter, SegmentCellKind>> = {
  "×": "reserved",
  "!": "unknown",
};

function LegendSwatch({ letter }: { letter: SegmentCellLetter }) {
  return (
    <i
      className="ip-seg-cell"
      data-letter={letter}
      data-kind={LETTER_CELL_KIND[letter] ?? "none"}
      aria-hidden
    >
      {/* □ 是空白干净格：色块只留干净格底色，里面不印字。 */}
      {letter === "□" ? null : letter}
    </i>
  );
}

interface SegmentLegendProps {
  counts: Record<SegmentCellLetter, number>;
  /** 名单没拉到的风险字母不显示。 */
  riskAvailable: Record<RiskKind, boolean>;
}

export function SegmentLegend({ counts, riskAvailable }: SegmentLegendProps) {
  const [openLetter, setOpenLetter] = React.useState<SegmentCellLetter | null>(null);
  const isShown = (letter: SegmentCellLetter) => {
    const riskKind = LETTER_RISK_KIND[letter];
    if (riskKind) {
      return riskAvailable[riskKind];
    }
    return letter !== "!" || counts["!"] > 0;
  };

  return (
    <>
      <div className="ip-seg-legend">
        {LEGEND_LETTERS.filter(isShown).map((letter) => {
          const hint = `${letter}：${SEGMENT_LETTER_LABELS[letter]}，点一下看解释`;
          return (
            <button
              key={letter}
              type="button"
              className="ip-seg-legend-item"
              title={hint}
              aria-label={hint}
              aria-pressed={openLetter === letter}
              onClick={() => setOpenLetter((current) => (current === letter ? null : letter))}
            >
              <LegendSwatch letter={letter} />
              <b>{counts[letter]}</b>
            </button>
          );
        })}
      </div>
      {openLetter != null && (
        <p className="ip-seg-legend-tip" role="status">
          <LegendSwatch letter={openLetter} />
          <span>
            <b>{SEGMENT_LETTER_LABELS[openLetter]}</b>：{LEGEND_TIP_DETAILS[openLetter]}
          </span>
        </p>
      )}
    </>
  );
}
