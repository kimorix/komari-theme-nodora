import { preloadable } from "@/utils/preloadable";

// 分栏视图里非经典风格的摘要与列表行，按风格拆成分包。
export const SplitSummaryClean = preloadable(() =>
  import("./SplitSummaryClean").then((m) => m.SplitSummaryClean),
);
export const SplitSummaryData = preloadable(() =>
  import("./SplitSummaryData").then((m) => m.SplitSummaryData),
);
export const SplitRowCleanBody = preloadable(() =>
  import("./SplitRowBody").then((m) => m.SplitRowCleanBody),
);
export const SplitRowDataBody = preloadable(() =>
  import("./SplitRowBody").then((m) => m.SplitRowDataBody),
);
