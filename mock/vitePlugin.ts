import type { Plugin } from "vite";

const BARE_SCRIPT = /<script>[\s\S]*?<\/script>/g;
/** index.html 早发请求的那段脚本，靠它挂的全局变量认出来。 */
const EARLY_REQUESTS_MARK = "window.__nodoraEarly =";

function isMockRequest(originalUrl = "/"): boolean {
  const { pathname, searchParams } = new URL(originalUrl, "http://localhost");
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  return !isAdmin && searchParams.get("mock") === "1";
}

/** 去掉早发请求（那时模拟后端还没装好，会打到真实接口），并在应用入口之前装上模拟后端。 */
export function withMockBackend(html: string) {
  let removed = 0;
  const next = html.replace(BARE_SCRIPT, (script) => {
    if (!script.includes(EARLY_REQUESTS_MARK)) {
      return script;
    }
    removed += 1;
    return "";
  });
  // 首屏脚本改了写法时直接报错，否则预览会悄悄去请求真实接口。
  if (removed !== 1) {
    throw new Error("mock: 没找到 index.html 里的早发请求脚本");
  }
  return {
    html: next,
    tags: [
      {
        tag: "script",
        attrs: { type: "module", src: "/mock/install.ts" },
        injectTo: "head-prepend" as const,
      },
    ],
  };
}

/** 开发服务器上，地址带 ?mock=1 时改用模拟数据。只在 serve 时生效，正式构建不经过这里。 */
export function mockBackendPlugin(): Plugin {
  return {
    name: "nodora-mock-backend",
    apply: "serve",
    transformIndexHtml: {
      order: "pre",
      handler: (html, { originalUrl }) =>
        isMockRequest(originalUrl) ? withMockBackend(html) : html,
    },
  };
}
