/** 键序无关的 JSON 签名：对象的键先排序，内容相同就得到相同字符串。 */
export function stableStringify(value: unknown): string {
  return (
    JSON.stringify(value, (_key, item: unknown) => {
      if (item == null || typeof item !== "object" || Array.isArray(item)) {
        return item;
      }
      const record = item as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    }) ?? "undefined"
  );
}
