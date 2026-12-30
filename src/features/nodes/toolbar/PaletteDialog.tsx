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
    return lockBodyScroll();
  }, []);
  return (
    <dialog ref={ref} className="hd-dialog" aria-label="指标配色" onClose={onClose}>
      <form method="dialog">
        <button aria-label="关闭配色">
          <X size={18} />
        </button>
      </form>
      <React.Suspense fallback="正在加载配色…">
        <MetricColorPicker />
      </React.Suspense>
    </dialog>
  );
}
