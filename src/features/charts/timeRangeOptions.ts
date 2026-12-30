export interface TimeRangeOption {
  label: string;
  value: number;
}

// load 和 ping 共用同一套历史区间预设；唯一区别是是否在前面加 "实时" 选项，这由
// buildHistoryRangeOptions 的 includeRealtime 标志处理，而非改预设列表本身。
const TIME_RANGE_OPTIONS: TimeRangeOption[] = [
  { label: "1 小时", value: 1 },
  { label: "4 小时", value: 4 },
  { label: "1 天", value: 24 },
  { label: "7 天", value: 168 },
  { label: "30 天", value: 720 },
];

// Ping 详情只保留高分辨率仍有观察价值的四档。metric store 虽可保留更久，
// 但 30/90 天会退化到小时级 rollup，不再放进详情页快捷范围。
const PING_TIME_RANGE_OPTIONS: TimeRangeOption[] = TIME_RANGE_OPTIONS.filter(
  (option) => option.value <= 168,
);

function formatRangeLabel(hours: number) {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} 天`;
  }

  return `${hours} 小时`;
}

function buildHistoryRangeOptions(
  presets: TimeRangeOption[],
  maxHours: number | null | undefined,
  includeRealtime: boolean,
) {
  const options = includeRealtime ? [{ label: "实时", value: 0 }] : [];
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...options, ...presets];
  }

  const safeMaxHours = Math.floor(maxHours);
  const resolved = presets.filter((option) => option.value <= safeMaxHours);
  const hasExactMatch = resolved.some((option) => option.value === safeMaxHours);
  const largestPreset = presets[presets.length - 1]?.value ?? 0;

  // 保留时间大于前端最长快捷档时，不再把它动态追加成 90 天等超长按钮。
  // 小于最长档的非标准保留时间仍会显示，避免让用户选到后端已清理的数据范围。
  if (safeMaxHours > 0 && safeMaxHours < largestPreset && !hasExactMatch) {
    resolved.push({
      label: formatRangeLabel(safeMaxHours),
      value: safeMaxHours,
    });
  }

  return [...options, ...resolved];
}

export function buildLoadTimeRangeOptions(maxHours: number | null | undefined) {
  return buildHistoryRangeOptions(TIME_RANGE_OPTIONS, maxHours, true);
}

export function buildPingTimeRangeOptions(maxHours: number | null | undefined) {
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...PING_TIME_RANGE_OPTIONS];
  }
  const safeMaxHours = Math.floor(maxHours);
  if (safeMaxHours < 1) {
    // 保留期不足 1 小时：直接 filter 会得空列表，Instance 的默认 4h 随之越界、
    // RangeSelector 一个按钮也没有却仍以 4h 请求超出保留期的数据。
    // 仍给一个最小可用档（1 小时），保证列表非空、默认值落在列表内。
    return [{ label: "1 小时", value: 1 }];
  }
  return PING_TIME_RANGE_OPTIONS.filter((option) => option.value <= safeMaxHours);
}
