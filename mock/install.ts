import { installDevMockApi } from "./mockApi";

// 由 vitePlugin.ts 插在应用入口之前：模块按文档顺序执行，应用发出第一个请求时已经接管。
installDevMockApi();
