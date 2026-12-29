import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";

export function NotFound() {
  return (
    <div className="not-found flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="text-7xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">404</div>
      <p className="text-[15px] font-semibold text-[var(--text-primary)]">页面未找到</p>
      <p className="max-w-[300px] text-[13px] leading-relaxed text-[var(--text-tertiary)]">
        链接可能已失效，或这个节点已被移除。
      </p>
      <Link
        to="/"
        className="control-button mt-3 inline-flex min-h-11 items-center gap-1.5 px-5 text-[13px] font-medium"
      >
        <ArrowLeft size={14} strokeWidth={2.2} aria-hidden />
        返回全部节点
      </Link>
    </div>
  );
}
