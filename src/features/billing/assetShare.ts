// 资产页“剩余价值占比”环形图的切片计算：按剩余价值从大到小，最多保留若干份，
// 其余（以及占比过小的）合并成「其他」，避免一圈碎片。纯函数，便于单测。

interface ShareInput {
  uuid: string;
  name: string;
  value: number;
}

export interface ShareSlice {
  /** 单台机器为其 uuid；合并项为 "__other__"。 */
  key: string;
  name: string;
  value: number;
  share: number;
  /** 这一份包含哪些机器（合并项为多台），用于和表格行联动高亮。 */
  uuids: string[];
}

export const OTHER_SLICE_KEY = "__other__";

export function buildShareSlices(items: ShareInput[], maxSlices = 6, minShare = 0.04): ShareSlice[] {
  const positive = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) {
    return [];
  }
  const sorted = [...positive].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "zh-CN"));
  const kept: ShareSlice[] = [];
  const rest: ShareInput[] = [];
  for (const item of sorted) {
    const share = item.value / total;
    // 留一个位置给「其他」：机器数超过上限时只保留 maxSlices - 1 份
    const room = sorted.length > maxSlices ? maxSlices - 1 : maxSlices;
    if (kept.length < room && share >= minShare) {
      kept.push({ key: item.uuid, name: item.name, value: item.value, share, uuids: [item.uuid] });
    } else {
      rest.push(item);
    }
  }
  if (rest.length === 1 && kept.length < maxSlices) {
    const [only] = rest;
    kept.push({ key: only.uuid, name: only.name, value: only.value, share: only.value / total, uuids: [only.uuid] });
  } else if (rest.length > 0) {
    const value = rest.reduce((sum, item) => sum + item.value, 0);
    kept.push({
      key: OTHER_SLICE_KEY,
      name: `其他 ${rest.length} 台`,
      value,
      share: value / total,
      uuids: rest.map((item) => item.uuid),
    });
  }
  return kept;
}
