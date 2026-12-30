import { nodes } from "./mockNodes";

// 各模拟接口共用的响应构造与演示开关。

/** ?mockNodesFail=1：模拟节点列表读取失败（首页“读取失败 · 立即重试”与真正空状态的区分）。 */
export function nodesFailMode() {
  return new URLSearchParams(window.location.search).get("mockNodesFail") === "1";
}

// ?mockNoIp=1:模拟后端关闭 SendIpAddrToGuest(访客拿不到 ipv4/ipv6),复现“标签行为空”的场景。
export function publicNodes() {
  if (!new URLSearchParams(window.location.search).has("mockNoIp")) {
    return nodes;
  }
  return nodes.map((node) => ({ ...node, ipv4: "", ipv6: "" }));
}

export function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}
