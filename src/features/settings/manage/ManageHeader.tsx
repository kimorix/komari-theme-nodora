import { ArrowLeft, RefreshCw, Save } from "lucide-react";
import { Link } from "react-router";
import { Spinner } from "@/components/feedback/Spinner";

interface ManageHeaderProps {
  themeName: string;
  bindingSummary: string;
  saving: boolean;
  isDirty: boolean;
  saveDisabled: boolean;
  onReset: () => void;
  onSave: () => void;
}

export function ManageHeader({
  themeName,
  bindingSummary,
  saving,
  isDirty,
  saveDisabled,
  onReset,
  onSave,
}: ManageHeaderProps) {
  return (
    <header className="theme-masthead">
      <div className="theme-masthead-topline">
        <Link to="/" className="instance-page-back">
          <ArrowLeft size={14} />
          返回首页
        </Link>
        <div className="theme-manage-toolbar-actions">
          <button
            type="button"
            onClick={onReset}
            disabled={!isDirty || saving}
            className="theme-manage-button"
          >
            <RefreshCw size={14} />
            <span>重置</span>
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saveDisabled || saving}
            className="theme-manage-button is-primary"
          >
            {saving ? <Spinner size={14} /> : <Save size={14} />}
            <span>{saving ? "保存中" : "保存设置"}</span>
          </button>
        </div>
      </div>
      <div className="theme-masthead-main">
        <div className="theme-masthead-headings">
          <span className="theme-masthead-kicker">NODORA · 主题控制台</span>
          <h1 className="theme-masthead-title">主题设置</h1>
          <p className="theme-masthead-desc">
            集中调整 Nodora 的展示偏好与首页延迟绑定；保存后立即应用到当前站点。
          </p>
        </div>
        <dl className="theme-masthead-meta">
          <div>
            <dt>主题</dt>
            <dd>{themeName}</dd>
          </div>
          <div>
            <dt>已绑定 Ping</dt>
            <dd>{bindingSummary}</dd>
          </div>
        </dl>
      </div>
    </header>
  );
}
