import { clsx } from "clsx";
import type { ReactNode } from "react";

interface NoticeProps {
  tone: "success" | "error";
  children: ReactNode;
}

function Notice({ tone, children }: NoticeProps) {
  const success = tone === "success";
  return (
    <div
      role={success ? "status" : "alert"}
      aria-live={success ? "polite" : undefined}
      className={clsx("theme-manage-notice", success ? "is-success" : "is-error")}
    >
      {children}
    </div>
  );
}

interface ManageNoticesProps {
  message: string | null;
  error: string | null;
  adminError: string | null;
}

/** 保存结果与后台数据读取失败的提示。 */
export function ManageNotices({ message, error, adminError }: ManageNoticesProps) {
  if (!message && !error && !adminError) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3">
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {adminError && (
        <Notice tone="error">无法读取后台 Ping 任务或节点列表: {adminError}</Notice>
      )}
    </div>
  );
}
