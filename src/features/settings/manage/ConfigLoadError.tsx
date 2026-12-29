import { Link } from "react-router";

interface ConfigLoadErrorProps {
  error: unknown;
  onRetry: () => void;
}

export function ConfigLoadError({ error, onRetry }: ConfigLoadErrorProps) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div role="alert" className="space-y-2">
        <div className="text-[15px] font-semibold text-[var(--text-primary)]">无法读取主题配置</div>
        <p className="max-w-[32rem] text-[13px] text-[var(--text-secondary)]">
          {error instanceof Error ? error.message : "请稍后重试。"}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="control-button px-4 py-2 text-[13px] font-medium"
        >
          重试
        </button>
        <Link to="/" className="control-button px-4 py-2 text-[13px] font-medium">
          返回首页
        </Link>
      </div>
    </div>
  );
}
