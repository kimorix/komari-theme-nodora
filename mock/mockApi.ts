import { mockIpProfileFetch } from "./mockIpProfile";
import { ipInfoLatency, ipInfoLookup, ipInfoStatus } from "./mockIpInfo";
import { nodes } from "./mockNodes";
import { pingTasks } from "./mockPing";
import { json, nodesFailMode, publicNodes } from "./mockResponse";
import { handleRpc } from "./mockRpc";
import { defaultThemeSettings, mockFleetCumulative } from "./mockSite";

const DEFAULT_THEME = "Nodora";

interface MockContext {
  request: Request;
  url: URL;
  adminMode: boolean;
  /** 保存后的主题设置驻留内存，让「保存 → /api/public refetch」链路在 dev 里闭环。 */
  savedThemeSettings: Record<string, Record<string, unknown>>;
}

type MockHandler = (context: MockContext) => Response | Promise<Response>;

function unauthorized() {
  return json({ message: "unauthorized" }, { status: 401 });
}

function adminOnly(handler: MockHandler): MockHandler {
  return (context) => (context.adminMode ? handler(context) : unauthorized());
}

function themeOf(url: URL) {
  return url.searchParams.get("theme") ?? DEFAULT_THEME;
}

function handleMe({ adminMode }: MockContext) {
  return json(
    adminMode
      ? { logged_in: true, username: "mock-admin", uuid: "mock-admin-uuid" }
      : { logged_in: false, username: "", uuid: "" },
  );
}

function handleClientList() {
  return json(
    nodes.map(({ uuid, name, group, region, weight, expired_at }) => ({
      expired_at,
      uuid,
      name,
      group,
      region,
      weight,
    })),
  );
}

async function handleSaveSettings({ request, url, savedThemeSettings }: MockContext) {
  savedThemeSettings[themeOf(url)] = (await request.json()) as Record<string, unknown>;
  return json({ status: "success" });
}

function handlePublicConfig({ url, savedThemeSettings }: MockContext) {
  return json({
    sitename: "Nodora Ops",
    description: "全球节点运行状态",
    theme: DEFAULT_THEME,
    allow_cors: false,
    disable_password_login: false,
    oauth_enable: false,
    private_site: false,
    record_enabled: true,
    record_preserve_time: 30,
    ping_record_preserve_time: 30,
    metric_retention_days: 90,
    custom_head: "",
    custom_body: "",
    theme_settings: savedThemeSettings[themeOf(url)] ?? defaultThemeSettings(),
  });
}

function handleNodes() {
  return nodesFailMode() ? json({ message: "mock failure" }, { status: 503 }) : json(publicNodes());
}

async function handleIpInfoRefresh({ request }: MockContext) {
  const { uuid, ip } = (await request.json()) as { uuid: string; ip: string };
  return json({ ...ipInfoLookup(uuid, ip), related: { latency: ipInfoLatency(uuid, ip) } });
}

function ipInfoQuery(build: (uuid: string, ip: string) => unknown): MockHandler {
  return ({ url }) =>
    json(build(url.searchParams.get("uuid") ?? "", url.searchParams.get("ip") ?? ""));
}

const API_ROUTES: Record<string, MockHandler> = {
  "/api/me": handleMe,
  "/api/admin/client/list": adminOnly(handleClientList),
  "/api/admin/ping": adminOnly(() => json(pingTasks)),
  "/api/admin/theme/settings": adminOnly(handleSaveSettings),
  "/api/public": handlePublicConfig,
  "/api/nodes": handleNodes,
  "/api/admin/ip-info/v1/refresh": adminOnly(handleIpInfoRefresh),
  "/api/public/ip-info/v1/status": () => json(ipInfoStatus),
  "/api/public/ip-info/v1/lookup": ipInfoQuery(ipInfoLookup),
  "/api/public/ip-info/v1/latency": ipInfoQuery(ipInfoLatency),
  "/api/rpc2": ({ request }) => handleRpc(request),
};

function handleExternal(url: URL): Response | Promise<Response | null> {
  if (url.hostname === "api.frankfurter.dev") {
    return json([
      { base: "USD", quote: "CNY", rate: 7.18 },
      { base: "USD", quote: "EUR", rate: 0.86 },
      { base: "USD", quote: "JPY", rate: 146.4 },
    ]);
  }
  return mockIpProfileFetch(url);
}

export function installDevMockApi() {
  const nativeFetch = window.fetch.bind(window);
  // ?mock=1&admin=1 模拟已登录管理员，连带放开 /api/admin/*，设置页才可在 dev 调试。
  const adminMode = new URLSearchParams(window.location.search).get("admin") === "1";
  const savedThemeSettings: MockContext["savedThemeSettings"] = {};

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url, window.location.origin);
    const external = await handleExternal(url);
    if (external) {
      return external;
    }
    // vnstat 真累计汇总：非 /api/ 路径，单独拦截。
    if (url.pathname === "/fleet-traffic-total.json") {
      return json(mockFleetCumulative());
    }
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
      return nativeFetch(input, init);
    }
    return (
      API_ROUTES[url.pathname]?.({ request, url, adminMode, savedThemeSettings }) ??
      json({ message: `No mock for ${url.pathname}` }, { status: 404 })
    );
  };
}
