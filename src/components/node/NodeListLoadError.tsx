import { useState } from "react";
import { retryNodeInfoNow } from "@/hooks/useNode";

/**
 * 节点列表读取失败（审查 #6）：和“确实没有节点”分开，避免用户误以为节点被删；
 * 后台仍按退避自动重试，按钮只是跳过等待立即再拉一次。
 */
export function NodeListLoadError() {
  const [retrying, setRetrying] = useState(false);
  const retry = () => {
    setRetrying(true);
    void retryNodeInfoNow().finally(() => setRetrying(false));
  };
  return (
    <div
      className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]"
      role="alert"
    >
      <span className="text-[15px] text-[var(--text-secondary)]">节点列表读取失败</span>
      <span className="text-[12px]">正在自动重试，也可以立即再试一次</span>
      <button
        type="button"
        className="control-button mt-2 inline-flex min-h-11 items-center px-5 text-[13px] font-medium"
        onClick={retry}
        disabled={retrying}
        aria-busy={retrying || undefined}
      >
        {retrying ? "正在重试…" : "立即重试"}
      </button>
    </div>
  );
}
