const regionNames =
  typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["zh-CN"], { type: "region" }) : null;

/** 地区代码的中文名。 */
export function regionLabel(code: string) {
  if (code === "UN") {
    return "未知";
  }
  if (code === "HK") {
    return "香港";
  }
  if (code === "MO") {
    return "澳门";
  }
  return regionNames?.of(code) || code;
}
