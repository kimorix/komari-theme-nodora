import { useEffect, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { RISK_LIST_SOURCES, type RiskKind } from "./riskLists";
import type { useSegmentGrid } from "./useSegmentGrid";

/** 重扫完成的提示停留多久，之后回到“上次检测 HH:MM”。 */
const SCAN_TOAST_MS = 2000;
const SCAN_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

type SegmentGridState = ReturnType<typeof useSegmentGrid>;

function ScanProgress({ progress, onCancel }: {
  progress: SegmentGridState["progress"];
  onCancel: () => void;
}) {
  return (
    <>
      <span className="ip-seg-scan-label">检测中</span>
      <span className="ip-seg-legend-progress">
        {progress.done} / {progress.total}
      </span>
      <span className="ip-seg-scan-bar" aria-hidden>
        <i style={{ width: `${(progress.done / progress.total) * 100}%` }} />
      </span>
      <button
        type="button"
        className="ip-profile-text-btn ip-seg-retry ip-seg-cancel"
        aria-label="取消扫描"
        title="取消扫描"
        onClick={onCancel}
      >
        <X size={12} strokeWidth={2.2} aria-hidden />
      </button>
    </>
  );
}

function UpdateToast({ update }: { update: SegmentGridState["lastUpdate"] }) {
  const [shown, setShown] = useState<typeof update>(null);
  useEffect(() => {
    if (!update) {
      return;
    }
    setShown(update);
    const timer = window.setTimeout(() => setShown(null), SCAN_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [update]);
  return shown ? (
    <span className="ip-seg-toast">
      ✓ 已更新 · {shown.changed > 0 ? `${shown.changed} 格有变化` : "无变化"}
    </span>
  ) : null;
}

interface SegmentGridHeadProps {
  grid: SegmentGridState;
  /** 第三方查询关掉时不显示进度，重试类按钮置灰，免得成死按钮。 */
  thirdPartyEnabled: boolean;
  failedRiskKinds: RiskKind[];
  onRetryRisks: () => void;
  onRescan: () => void;
}

/** 网格顶部操作行：扫描进度，或上次检测时间与重新检测按钮。 */
export function SegmentGridHead({
  grid,
  thirdPartyEnabled,
  failedRiskKinds,
  onRetryRisks,
  onRescan,
}: SegmentGridHeadProps) {
  if (!grid.done) {
    return (
      <div className="ip-seg-head">
        {thirdPartyEnabled ? (
          <ScanProgress progress={grid.progress} onCancel={grid.cancel} />
        ) : (
          <span className="ip-seg-legend-progress">已暂停</span>
        )}
      </div>
    );
  }
  const failedLabels = failedRiskKinds.map((kind) => RISK_LIST_SOURCES[kind].label).join("、");
  return (
    <div className="ip-seg-head">
      {failedLabels ? (
        <button
          type="button"
          className="ip-profile-text-btn ip-seg-risk-retry"
          title={`重新拉取失败的风险名单：${failedLabels}`}
          disabled={!thirdPartyEnabled}
          onClick={onRetryRisks}
        >
          重试风险名单
        </button>
      ) : null}
      <UpdateToast update={grid.lastUpdate} />
      {grid.lastScanAt != null ? (
        <span className="ip-seg-last-scan">
          上次检测 {SCAN_TIME_FORMATTER.format(grid.lastScanAt)}
        </span>
      ) : null}
      <button
        type="button"
        className="ip-profile-text-btn ip-seg-retry"
        aria-label="重新检测"
        title="重新检测"
        disabled={!thirdPartyEnabled}
        onClick={onRescan}
      >
        <RotateCcw size={12} strokeWidth={2.2} aria-hidden />
      </button>
    </div>
  );
}
