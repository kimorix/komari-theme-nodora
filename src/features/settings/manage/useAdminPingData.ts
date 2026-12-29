import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { getAdminClients, getAdminPingTasks } from "@/services/api";
import { isAuthError } from "@/services/http/apiClient";
import { sortClients, sortTasks } from "./model";

const ADMIN_QUERY_STALE_MS = 30_000;

/** 设置页用到的后台数据：Ping 任务与节点列表。 */
export function useAdminPingData() {
  const tasksQuery = useQuery({
    queryKey: ["admin", "ping-tasks"],
    queryFn: ({ signal }) => getAdminPingTasks({ signal }),
    staleTime: ADMIN_QUERY_STALE_MS,
    retry: false,
  });
  const clientsQuery = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: ADMIN_QUERY_STALE_MS,
    retry: false,
  });
  const tasks = React.useMemo(() => sortTasks(tasksQuery.data ?? []), [tasksQuery.data]);
  const clients = React.useMemo(() => sortClients(clientsQuery.data ?? []), [clientsQuery.data]);

  return {
    tasks,
    clients,
    tasksLoading: tasksQuery.isLoading,
    clientsLoading: clientsQuery.isLoading,
    clientsFailed: clientsQuery.error != null,
    accessDenied: isAuthError(tasksQuery.error) || isAuthError(clientsQuery.error),
    errorMessage: tasksQuery.error?.message || clientsQuery.error?.message || null,
  };
}

export type AdminPingData = ReturnType<typeof useAdminPingData>;
