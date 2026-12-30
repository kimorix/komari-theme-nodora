import { clamp, isFiniteNumber, isPositiveNumber } from "@/utils/numbers";

// 桶内偏离均值超过这个相对比例才判定为「真尖峰」，保峰模式下输出极值而非均值。
// 调小 → 更多波动被保留（线更跳）；调大 → 只有非常突出的尖峰才显出来。
const PEAK_PRESERVE_SPIKE_RATIO = 0.3;

/** 对齐到同一时间轴的一条序列：null = 真实断点，undefined = 该时刻没有采样。 */
export type AlignedSeries = Array<number | null | undefined>;

interface AlignedData {
  times: number[];
  perTask: AlignedSeries[];
}

/** 一条序列在一个桶内的值：给出落在桶里的点下标，返回代表值（没有可用值时 undefined）。 */
type BucketReducer = (seriesIndex: number, pointIndexes: number[]) => number | undefined;

/** 按时间等宽分桶，返回每个非空桶内的点下标；不需要或无法分桶时返回 null。 */
function groupIntoBuckets(times: number[], maxPoints: number): number[][] | null {
  const start = times[0];
  const span = times[times.length - 1] - start;
  if (times.length <= maxPoints || maxPoints <= 0 || !(span > 0)) {
    return null;
  }
  const buckets = Array.from({ length: maxPoints }, (): number[] => []);
  times.forEach((time, index) => {
    const bucket = clamp(Math.floor(((time - start) / span) * maxPoints), 0, maxPoints - 1);
    buckets[bucket].push(index);
  });
  return buckets.filter((indexes) => indexes.length > 0);
}

function downsampleAlignedWith(
  { times, perTask }: AlignedData,
  maxPoints: number,
  reduceBucket: BucketReducer,
): AlignedData {
  const buckets = groupIntoBuckets(times, maxPoints);
  if (!buckets) {
    return { times, perTask };
  }
  return {
    times: buckets.map((indexes) => mean(indexes.map((index) => times[index]))),
    perTask: perTask.map((series, seriesIndex) =>
      buckets.map((indexes) =>
        // 断点优先：桶内有任何 null 就保持断开，避免丢包被均值吞掉。
        indexes.some((index) => series[index] === null)
          ? null
          : reduceBucket(seriesIndex, indexes.filter((index) => isFiniteNumber(series[index]))),
      ),
    ),
  };
}

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 保峰：取偏离均值更大的一侧极值；只有偏离超过阈值才用极值，否则保持均值基线干净。 */
function preservePeak(values: number[], average: number) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const extreme = max - average >= average - min ? max : min;
  const isPeak = average > 0 && Math.abs(extreme - average) > average * PEAK_PRESERVE_SPIKE_RATIO;
  return isPeak ? extreme : average;
}

// 按时间等宽分桶降采样：降到 uPlot 抽稀阈值以下避免尖刺。
// 三态保留：任何 null→null，有值→见下，全 off-phase→undefined（跨过、不当断点）。
// preservePeaks=false（默认）：桶内取均值——平滑，但单点尖峰会被均值吞掉。
// preservePeaks=true：平坦桶仍取均值，但桶内极值偏离均值超过 PEAK_PRESERVE_SPIKE_RATIO
//   时输出该极值——让真实尖峰/突降穿透降采样显示出来（配合关闭额外滑动平均使用）。
export function downsampleAligned(
  times: number[],
  perTask: AlignedSeries[],
  maxPoints: number,
  preservePeaks = false,
): AlignedData {
  return downsampleAlignedWith({ times, perTask }, maxPoints, (seriesIndex, indexes) => {
    if (indexes.length === 0) {
      return undefined;
    }
    const values = indexes.map((index) => perTask[seriesIndex][index] as number);
    const average = mean(values);
    return preservePeaks ? preservePeak(values, average) : average;
  });
}

// 与 downsampleAligned 相同的时间分桶规则，但数值按每个点代表的原始样本数加权。
// Ping 丢包率必须走这条路径：例如 1/1 丢包与 0/59 丢包合并后应为 1/60，
// 不能把 100% 和 0% 简单平均成 50%。null 仍代表真实断点，undefined 仍是错相采样。
export function downsampleWeightedAligned(
  times: number[],
  perTask: AlignedSeries[],
  perTaskWeights: AlignedSeries[],
  maxPoints: number,
): AlignedData {
  return downsampleAlignedWith({ times, perTask }, maxPoints, (seriesIndex, indexes) => {
    let valueSum = 0;
    let weightSum = 0;
    for (const index of indexes) {
      const weight = perTaskWeights[seriesIndex]?.[index];
      if (isPositiveNumber(weight)) {
        valueSum += (perTask[seriesIndex][index] as number) * weight;
        weightSum += weight;
      }
    }
    return weightSum > 0 ? valueSum / weightSum : undefined;
  });
}
