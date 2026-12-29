import { preloadable } from "@/utils/preloadable";

export const MobileCardStyleSheet = preloadable(() =>
  import("./MobileCardStyleSheet").then((m) => m.MobileCardStyleSheet),
);
export const ViewStylePanel = preloadable(() =>
  import("./ViewStylePanel").then((m) => m.ViewStylePanel),
);
