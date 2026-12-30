import * as React from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { trapTabKey } from "@/utils/focusTrap";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { lockBodyScroll } from "@/utils/scrollLock";
import type { IpFamily } from "./ipAddress";
import { availableFamilies, type IpProfileAddresses } from "./ipProfileAddresses";
import { IpProfileContent } from "./IpProfileContent";
import { isSegmentCellSheetOpen } from "./SegmentCellSheet";
// 分段按钮样式在 subpage-panel.css；从首页直接打开画像时没有别的页面会带上它。
import "@/styles/subpage-panel.css";
import "@/features/ip-profile/styles/ip-profile.css";
import "@/features/ip-profile/styles/ip-profile-body.css";
import "@/features/ip-profile/styles/ip-segment-grid.css";
import "@/features/ip-profile/styles/ip-segment-detail.css";
import "@/features/ip-profile/styles/ip-segment-prefix.css";

interface IpProfileSheetProps {
  addresses: IpProfileAddresses;
  /** 网址请求的地址类型；节点没有该类地址时退回第一个可用的。 */
  requested: IpFamily;
  /** 首页打开时在标题下注明是哪个节点。 */
  title?: string;
  /** 节点公开备注原文：末尾可能带流媒体检测块，画像里解析成“流媒体解锁”。 */
  streamRemark?: string | null;
  onFamily: (family: IpFamily) => void;
  onClose: () => void;
}

/** 画像抽屉：桌面在右侧滑出，手机从底部升起。 */
export function IpProfileSheet({
  addresses,
  requested,
  title,
  streamRemark,
  onFamily,
  onClose,
}: IpProfileSheetProps) {
  const mobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const families = availableFamilies(addresses);
  const family = families.includes(requested) ? requested : families[0];
  const ip = (family === 4 ? addresses.v4 : addresses.v6) ?? "";

  // 父组件每次渲染都新生成 onClose，用 ref 存，锁滚动与焦点恢复只在挂载/卸载时各走一次。
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => {
    onCloseRef.current = onClose;
  });

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // 格子详情浮层开着时 Esc 先关浮层，不关抽屉。
      if (event.key === "Escape" && !isSegmentCellSheetOpen()) {
        onCloseRef.current();
      } else if (event.key === "Tab" && panelRef.current) {
        trapTabKey(event, panelRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const unlock = lockBodyScroll();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlock();
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className={clsx("ip-profile-layer", mobile ? "is-sheet" : "is-drawer")}>
      <button
        type="button"
        className="ip-profile-scrim"
        aria-label="关闭 IP 画像"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={panelRef}
        className="ip-profile-panel"
        role="dialog"
        aria-modal="true"
        aria-label="IP 画像"
        tabIndex={-1}
      >
        {mobile && <span className="ip-profile-grabber" aria-hidden />}
        <IpProfileContent
          key={ip}
          ip={ip}
          family={family}
          families={families}
          subtitle={title}
          streamRemark={streamRemark}
          onFamily={onFamily}
          onClose={onClose}
        />
      </div>
    </div>,
    document.body,
  );
}
