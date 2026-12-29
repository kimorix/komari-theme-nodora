import { fileURLToPath, URL } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** 预加载 Latin 数字字体：不然要等样式解析完才发现它，数字会先用系统字体画一遍再跳字。 */
function preloadCriticalFontPlugin(): Plugin {
  return {
    name: "preload-critical-inter-latin-font",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) {
          return [];
        }
        const fontFile = Object.keys(ctx.bundle).find((fileName) =>
          /(^|\/)inter-latin-wght-normal-[^/]+\.woff2$/.test(fileName),
        );
        if (!fontFile) {
          return [];
        }
        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              href: `/${fontFile.replace(/^\/+/, "")}`,
              as: "font",
              type: "font/woff2",
              crossorigin: "",
            },
            injectTo: "head",
          },
        ];
      },
    },
  };
}

/**
 * 主样式默认会挡住首次绘制，慢网下手机要白屏等它下载完，index.html 里的加载圈也画不出来。
 * 改成 media="print" 异步加载，到了再切回 all；print 的下载优先级最低，所以另加 preload 提回来。
 * 应用要等它就绪才渲染，见 src/utils/stylesReady.ts。
 */
function asyncEntryCssPlugin(): Plugin {
  return {
    name: "async-entry-css",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.bundle) {
          return html;
        }
        let count = 0;
        const next = html.replace(
          /<link rel="stylesheet" crossorigin href="([^"]+)">/g,
          (_tag, href: string) => {
            count += 1;
            const apply = "this.onload=this.onerror=null;this.media='all'";
            return (
              `<link rel="preload" as="style" crossorigin href="${href}">\n    ` +
              `<link rel="stylesheet" crossorigin href="${href}" media="print" onload="${apply}" onerror="${apply}">`
            );
          },
        );
        // Vite 换了输出格式时要让构建失败，否则会悄悄退回白屏。
        if (count === 0) {
          throw new Error("async-entry-css: 没找到入口样式标签");
        }
        return next;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadCriticalFontPlugin(), asyncEntryCssPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/support/setup.ts"],
    // tests/app 挂载整个应用，CI 机器上单条可能要好几秒。
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      // 口径固定：全部生产源码都算，只去掉开发用模拟后端与类型声明。
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/dev/**", "src/**/*.d.ts"],
      reporter: ["text-summary", "json-summary"],
      // 只防退步：略低于当前水平，留出改动余量；页面单独设线，不能靠工具函数拉平。
      thresholds: {
        statements: 85,
        branches: 75,
        functions: 85,
        lines: 85,
        "src/pages/*.tsx": { lines: 80 },
      },
    },
  },
  build: {
    // 与 CSS 实际基线对齐:全站大量 color-mix()/oklch(需 Chrome 111 / Safari 16.2+),
    // JS 没必要为更老的引擎转译。
    target: ["es2022", "chrome111", "safari16.2", "firefox113"],
    rolldownOptions: {
      output: {
        codeSplitting: {
          // 按 priority 从高到低认领模块。react 必须先于 charts：uplot-react 依赖 react，
          // 分组默认连依赖一起收，顺序反了 react 会被收进 charts，首页就得下载整个图表库。
          groups: [
            {
              name: "react",
              test: /[\\/]node_modules[\\/](?:react|react-dom|react-router|scheduler)[\\/]/,
              priority: 4,
            },
            { name: "query", test: /[\\/]node_modules[\\/]@tanstack[\\/]/, priority: 3 },
            { name: "validation", test: /[\\/]node_modules[\\/]zod[\\/]/, priority: 3 },
            // 图标是按图标分文件的 ESM，不收拢会散成一堆不到 1KB 的分包。
            { name: "icons", test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 3 },
            { name: "charts", test: /[\\/]node_modules[\\/](?:uplot|uplot-react)[\\/]/, priority: 2 },
            // 首屏必经的业务模块合成一块；否则凡是和懒加载页面共用的都会单独成包，首屏多出二十来个小请求。
            { name: "app", tags: ["$initial"], priority: 1 },
          ],
        },
      },
    },
  },
});
