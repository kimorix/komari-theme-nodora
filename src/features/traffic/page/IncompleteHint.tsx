import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/InfoTip";
import type { YesterdaySummary } from "@/features/traffic/model/yesterdaySummary";

/** 提示框里最多点名几台，多了用“等 N 台”收尾，免得长名单撑满一屏。 */
const NAME_LIMIT = 4;

function formatNameList(names: readonly string[]): string {
  if (names.length <= NAME_LIMIT) {
    return names.join("、");
  }
  return `${names.slice(0, NAME_LIMIT).join("、")} 等 ${names.length} 台`;
}

interface IncompleteHintProps {
  yesterday: YesterdaySummary;
  className: string;
  icon: ReactNode;
  trailing?: ReactNode;
}

/** “N 台不完整，未计入对比”：可点开、可聚焦，说明是哪几台、为什么、涨跌只比其余几台。 */
export function IncompleteHint({ yesterday, className, icon, trailing }: IncompleteHintProps) {
  const { incompleteNames: names, compare } = yesterday;
  if (names.length === 0) {
    return null;
  }
  return (
    <InfoTip
      className={className}
      triggerClassName="traffic-incomplete-chip"
      label={`${names.length} 台昨日数据不完整，未计入对比，点按查看说明`}
      trigger={
        <>
          {icon}
          <span>{names.length} 台不完整，未计入对比</span>
          {trailing}
        </>
      }
    >
      <span>
        昨日这 {names.length} 台有一段时间没上报（中途离线或采样缺失），昨日全天数值偏小：
      </span>
      <strong className="info-tip-names">{formatNameList(names)}</strong>
      <span>
        {compare.nodes === 0
          ? "其余节点也没有可比的数据，所以上面不显示涨跌。"
          : `上面的涨跌只比较其余 ${compare.nodes} 台。`}
      </span>
    </InfoTip>
  );
}
