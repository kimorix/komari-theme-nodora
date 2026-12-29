import { describe, expect, it } from "vitest";
import {
  getTodayTrafficRecordRangeHours,
  getTodayTrafficRefreshInterval,
} from "@/hooks/todayTrafficQueryPolicy";
import {
  getTodayTrafficQueryOptions,
  throwIfSignalAborted,
} from "@/hooks/useTodayTrafficStats";

// 1.8.967：激活注册表已删。挂载即查、卸载即停是 TanStack Query 自身语义，
// “只在某时查”由调用方把 enabled 传给查询选项——这里只测选项的门控，
// 不再测“谁激活、谁失活”的共享状态（那套状态已不存在）。
describe("getTodayTrafficQueryOptions（enabled 门控）", () => {
  const NOW = Date.parse("2026-11-30T12:00:00+08:00");

  it("默认启用：有 uuid 即查，查询键带模式与节点", () => {
    const options = getTodayTrafficQueryOptions(["node-a"], NOW, "summary");
    expect(options.enabled).toBe(true);
    expect(options.queryKey).toContain("summary");
    expect(options.queryKey).toContain("node-a");
  });

  it("enabled=false 时不查（弹层关闭、主题开关关闭）", () => {
    expect(
      getTodayTrafficQueryOptions(["node-a"], NOW, "summary", false).enabled,
    ).toBe(false);
  });

  it("空 uuid 列表不查", () => {
    expect(getTodayTrafficQueryOptions([], NOW, "summary").enabled).toBe(false);
    expect(
      getTodayTrafficQueryOptions([], NOW, "summary", true).enabled,
    ).toBe(false);
  });
});

describe("today traffic query policy", () => {
  it("adds a full buffer hour so records include a pre-midnight counter baseline", () => {
    const startMs = Date.parse("2026-08-06T00:00:00+08:00");
    const endMs = Date.parse("2026-08-06T23:58:00+08:00");

    expect(getTodayTrafficRecordRangeHours(startMs, endMs)).toBe(25);
  });

  it("keeps successful metrics and compatibility records refreshing", () => {
    expect(getTodayTrafficRefreshInterval("metrics", false)).toBe(5 * 60 * 1000);
    expect(getTodayTrafficRefreshInterval("records", false)).toBe(5 * 60 * 1000);
  });

  it("retries failed queries on a shorter interval without polling an idle query", () => {
    expect(getTodayTrafficRefreshInterval("metrics", true)).toBe(60 * 1000);
    expect(getTodayTrafficRefreshInterval("records", true)).toBe(60 * 1000);
    expect(getTodayTrafficRefreshInterval(undefined, true)).toBe(60 * 1000);
    expect(getTodayTrafficRefreshInterval(undefined, false)).toBe(false);
  });

  it("uses the abort flag directly for older Safari without throwIfAborted", () => {
    const controller = new AbortController();
    controller.abort();

    expect(() => throwIfSignalAborted(controller.signal)).toThrowError(
      expect.objectContaining({ name: "AbortError" }),
    );
  });
});
