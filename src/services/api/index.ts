// 接口统一出口：调用方只从这里引，不必关心内部怎么拆。
export { ApiRequestError, warnDegradedOnce } from "@/services/http/apiClient";
export { MetricApiUnavailableError } from "@/services/rpc/metricQuery";
export { getAdminEntryPath, saveThemeSettings } from "./adminApi";
export { getMe, getPublic } from "./siteApi";
export { getAdminClients, getNodes, getNodesLatestStatus } from "./nodesApi";
export { getLoadRecords } from "./loadApi";
export { getTodayTrafficMetrics } from "./trafficApi";
export { getAdminPingTasks } from "./pingTasksApi";
export {
  getPingOverview,
  getPingOverviewStats,
  getPingRecords,
  prewarmPingOverviewDependencies,
} from "./pingApi";
