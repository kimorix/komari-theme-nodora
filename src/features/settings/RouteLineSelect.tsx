import { Check, ChevronDown } from "lucide-react";
import {
  availableTransitCarriers,
  CARRIERS,
  findRouteLine,
  formatRouteValue,
  isHiddenRouteValue,
  judgeRouteLeg,
  parseRouteValue,
  ROUTE_LINE_GROUPS,
  ROUTE_TIER_LABELS,
  type CarrierKey,
} from "@/features/ping/carrierRoutes";
import { NodePopover } from "@/components/ui/NodePopover";

function carrierNameOf(key: CarrierKey) {
  return CARRIERS.find((item) => item.key === key)?.name ?? key;
}

function resolveRouteKind(value: string): "auto" | "other" | "line" {
  if (value === "") {
    return "auto";
  }
  return isHiddenRouteValue(value) ? "other" : "line";
}

/**
 * 回程 / 去程路线栏位:主线下拉 + 转接幽灵按钮;去程栏位与回程共用同一套下拉(leg="out")。
 * 没有自由输入,没有「自定义」;选项只有三类:自动识别 / 线路 / 其他。
 * 三栏共用全量线路表(电信 6 + 联通 4 + 移动 3),可跨运营商选;闭合按钮显示所选线路的归属标签。
 * 存量值自动解析:"163（经移动转接）" → 主线 163 + 转接移动;"163（经9929转接）" → 转接联通(9929 归一化成运营商)。
 * 未列出的存量线路(如"自建专线")不静默丢弃:按钮以中性标签原样展示,直到用户选了正式选项。
 * 主线一改,原来选的转接和新主线同归属时自动回落到无。
 * 选项右侧的等级按本栏运营商判定(judgeRouteLeg):联通栏里的 CMIN2 显示“普通”,与卡片、详情页一致。
 */
export function RouteField({
  directionName,
  value,
  onCommit,
  leg = "back",
}: {
  directionName: string;
  value: string;
  onCommit: (next: string) => void;
  leg?: "back" | "out";
}) {
  const legName = leg === "out" ? "去程" : "回程";
  // 回程转接沿用原文案(「电信转接」),去程转接加方向字区分。
  const transitName = `${directionName}${leg === "out" ? "去程" : ""}转接`;
  const trimmed = value.trim();
  const kind = resolveRouteKind(trimmed);
  const parsed = kind === "line" ? parseRouteValue(trimmed) : { main: "", transit: null };
  const line = kind === "line" ? findRouteLine(parsed.main) : undefined;
  const owner = line?.carrier ?? null;
  const columnCarrier = CARRIERS.find((item) => item.name === directionName)?.key ?? null;
  const optionTier = (option: string, fallback: CarrierKey) =>
    judgeRouteLeg(columnCarrier ?? findRouteLine(option)?.carrier ?? fallback, option).tier;

  const pickLine = (next: string) => {
    const nextOwner = findRouteLine(next)?.carrier ?? null;
    // 主线改了归属,原来选的转接和新主线同归属时自动回落到无。
    const keepTransit = kind === "line" && parsed.transit !== nextOwner ? parsed.transit : null;
    onCommit(formatRouteValue(next, keepTransit));
  };

  return (
    <div className="route-field">
      <span className="route-field-direction">{directionName}</span>

      {/* 主线下拉:行内标签贴左、等级贴右,选中行金色 ✓ + 浅底高亮。 */}
      <NodePopover
        label={`${directionName}${legName}路线`}
        width={340}
        className="node-mini-popover-select"
        triggerClassName="route-line-select-wrap"
        trigger={
          <button type="button" className="route-line-select" aria-label={`${directionName}${legName}路线`}>
            <span className="route-line-select-value">
              {kind === "auto" && <span className="route-line-select-auto">自动识别</span>}
              {kind === "other" && <span className="route-line-select-other">其他</span>}
              {kind === "line" &&
                (line ? (
                  <span className="route-line-select-tag">
                    {carrierNameOf(owner ?? "ct").charAt(0)} {parsed.main}
                  </span>
                ) : (
                  <span className="route-line-select-neutral">{parsed.main}</span>
                ))}
            </span>
            <ChevronDown size={13} aria-hidden />
          </button>
        }
      >
        {(close) => (
          <div className="route-select-list">
            <button
              type="button"
              className="route-select-option"
              data-selected={kind === "auto" || undefined}
              onClick={() => {
                onCommit("");
                close();
              }}
            >
              <span className="route-select-auto">
                自动识别
                <span className="route-select-auto-note">（按标签 / 备注识别）</span>
              </span>
              <span className="route-select-tier is-muted">自动</span>
              {kind === "auto" && <Check size={13} aria-hidden />}
            </button>
            {ROUTE_LINE_GROUPS.map((group) => (
              <div key={group.carrier} className="route-select-group">
                <div className="route-select-group-title">{group.name}</div>
                {group.lines.map((option) => {
                  const optionLine = findRouteLine(option);
                  const tier = optionTier(option, group.carrier);
                  const selected = kind === "line" && parsed.main === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      className="route-select-option"
                      data-selected={selected || undefined}
                      onClick={() => {
                        pickLine(option);
                        close();
                      }}
                    >
                      <span className="route-select-tag">
                        {carrierNameOf(optionLine?.carrier ?? group.carrier).charAt(0)} {option}
                      </span>
                      <span
                        className="carrier-route-seg route-select-tier"
                        data-tier={tier}
                      >
                        {ROUTE_TIER_LABELS[tier]}
                      </span>
                      {selected && <Check size={13} aria-hidden />}
                    </button>
                  );
                })}
              </div>
            ))}
            <button
              type="button"
              className="route-select-option"
              data-selected={kind === "other" || undefined}
              onClick={() => {
                onCommit("-");
                close();
              }}
            >
              <span className="route-line-select-other">其他</span>
              <span className="route-select-hidden-note">不展示</span>
              {kind === "other" && <Check size={13} aria-hidden />}
            </button>
            {/* 明确的清除：已选了线路/其他时才能点，点后回到空值（自动识别）。 */}
            {kind !== "auto" && (
              <button
                type="button"
                className="route-select-option route-select-clear"
                onClick={() => {
                  onCommit("");
                  close();
                }}
              >
                <span className="route-select-clear-label">清除选择</span>
                <span className="route-select-hidden-note">回到自动识别</span>
              </button>
            )}
          </div>
        )}
      </NodePopover>

      {/* 转接幽灵按钮:透明底 + 淡边框,比主线按钮低一档;没选转接时只显示「无转接」,没有经字。
          主线为空(自动识别)或为其他(隐藏)时无可依附的线路,禁用并提示先选一条线路。 */}
      <NodePopover
        label={transitName}
        width={196}
        className="node-mini-popover-select"
        trigger={
          <button
            type="button"
            className="route-transit-btn"
            disabled={kind !== "line"}
            title={kind !== "line" ? "先选一条线路" : undefined}
            aria-label={transitName}
          >
            {kind === "line" && parsed.transit ? (
              <span>
                <span className="route-transit-jing">经</span> {carrierNameOf(parsed.transit)}
              </span>
            ) : (
              <span>无转接</span>
            )}
            <ChevronDown size={12} aria-hidden />
          </button>
        }
      >
        {(close) => (
          <div className="route-select-list">
            <button
              type="button"
              className="route-select-option"
              data-selected={kind === "line" && !parsed.transit ? true : undefined}
              onClick={() => {
                onCommit(formatRouteValue(parsed.main, null));
                close();
              }}
            >
              <span>无转接</span>
              {kind === "line" && !parsed.transit && <Check size={13} aria-hidden />}
            </button>
            {availableTransitCarriers(owner).map((carrier) => {
              const selected = kind === "line" && parsed.transit === carrier;
              return (
                <button
                  key={carrier}
                  type="button"
                  className="route-select-option"
                  data-selected={selected || undefined}
                  onClick={() => {
                    onCommit(formatRouteValue(parsed.main, carrier));
                    close();
                  }}
                >
                  <span>
                    <span className="route-transit-jing">经</span> {carrierNameOf(carrier)}
                  </span>
                  {selected && <Check size={13} aria-hidden />}
                </button>
              );
            })}
          </div>
        )}
      </NodePopover>
    </div>
  );
}
