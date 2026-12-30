import * as React from "react";
import { X } from "lucide-react";
import { preloadable } from "@/utils/preloadable";
import { lockBodyScroll } from "@/utils/scrollLock";

const MetricColorPicker = preloadable(() =>
  import("./MetricColorPicker").then((m) => m.MetricColorPicker),
);

export function PaletteDialog({ onClose }: { onClose: () => void }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    ref.current?.showModal();
    // 焦点放在弹窗本身，不让关闭按钮一打开就带着焦点框。
    ref.current?.focus();
    return lockBodyScroll();
  }, []);
  return (
    <dialog ref={ref} className="hd-dialog" tabIndex={-1} aria-label="卡片配色" onClose={onClose}>
      <form method="dialog" className="hd-dialog-head">
        <h2>卡片配色</h2>
        <button aria-label="关闭配色">
          <X size={18} aria-hidden />
        </button>
      </form>
      <React.Suspense fallback={<p className="hd-dialog-loading">正在加载配色…</p>}>
        <MetricColorPicker />
      </React.Suspense>
    </dialog>
  );
}
