/** 普通对象（非数组、非 null）；外部数据逐字段校验前先过这一道。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
