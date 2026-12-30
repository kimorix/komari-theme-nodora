import { preloadable } from "@/utils/preloadable";

export const FilterSheet = preloadable(() =>
  import("./FilterSheet").then((m) => m.FilterSheet),
);
export const ViewStylePanel = preloadable(() =>
  import("./ViewStylePanel").then((m) => m.ViewStylePanel),
);
