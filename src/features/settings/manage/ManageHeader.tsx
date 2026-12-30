import { ArrowLeft, RefreshCw, Save } from "lucide-react";
import { Link } from "react-router";
import { Spinner } from "@/components/feedback/Spinner";

interface ManageHeaderProps {
  saving: boolean;
  isDirty: boolean;
  saveDisabled: boolean;
  onReset: () => void;
  onSave: () => void;
}

export function ManageHeader({
  saving,
  isDirty,
  saveDisabled,
  onReset,
  onSave,
}: ManageHeaderProps) {
  return (
    <header className="tm-bar">
      <Link to="/" className="tm-back" aria-label="返回首页">
        <ArrowLeft size={18} aria-hidden />
      </Link>
      <h1>主题设置</h1>
      <span className="tm-dirty" role="status">
        {isDirty && !saving ? "有未保存的更改" : ""}
      </span>
      <button
        type="button"
        onClick={onReset}
        disabled={!isDirty || saving}
        className="theme-manage-button"
      >
        <RefreshCw size={14} aria-hidden />
        <span>重置</span>
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saveDisabled || saving}
        className="theme-manage-button is-primary"
      >
        {saving ? <Spinner size={14} /> : <Save size={14} aria-hidden />}
        <span>{saving ? "保存中" : "保存设置"}</span>
      </button>
    </header>
  );
}
