import * as React from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { InstanceFocus } from "./InstanceFocus";
import { MobileDetail } from "./MobileDetail";
import { readHistoryIdx, useDetailOrigin } from "./detailOrigin";
import { formatRegionLabel, readHomeFilters } from "./instanceUrlState";
import { resolveSiblings, useSwitchableNodes, type SwitchableNode } from "./useSwitchableNodes";

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "reset", "range"].includes(type);
  }
  return Boolean(target.closest("[role='textbox'], [role='combobox'], [role='listbox']"));
}

/** 「← 返回全部节点」+ 保留的首页筛选 + 上一台 / 下一台玻璃胶囊；手机端换成 MobileDetail。 */
export function InstanceHeaderBar({ uuid, nodeName }: { uuid: string; nodeName?: string }) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const origin = useDetailOrigin();
  const nodes = useSwitchableNodes();
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);

  // 只有当前这条 history 紧跟在记录下的首页之后，才能放心 -1；否则直接去 "/"。
  const canPopToHome = origin != null && origin.idx != null && readHistoryIdx() === origin.idx + 1;
  const filters = React.useMemo(
    () => (canPopToHome && origin ? readHomeFilters(origin.search) : null),
    [canPopToHome, origin],
  );
  const filterLabels = [
    filters?.group ?? null,
    filters?.region ? formatRegionLabel(filters.region) : null,
  ].filter((label): label is string => Boolean(label));

  const { list, index, prev, next } = React.useMemo(
    () => resolveSiblings(nodes, uuid, filters),
    [filters, nodes, uuid],
  );

  const goBack = React.useCallback(() => {
    if (canPopToHome) {
      navigate(-1);
    } else {
      navigate("/");
    }
  }, [canPopToHome, navigate]);

  const goTo = React.useCallback(
    (node: SwitchableNode | null) => {
      if (!node || node.uuid === uuid) {
        return;
      }
      // replace：切换节点不堆叠 history，返回仍是一步回首页；保留 ?tab/range 便于横向对比。
      navigate(
        { pathname: `/instance/${encodeURIComponent(node.uuid)}`, search },
        { replace: true, preventScrollReset: true },
      );
    },
    [navigate, search, uuid],
  );

  React.useEffect(() => {
    if (!prev || !next) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "j") {
        event.preventDefault();
        goTo(prev);
      } else if (key === "k") {
        event.preventDefault();
        goTo(next);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goTo, next, prev]);

  const groupCrumb = filters?.group ?? null;
  const backLabel = filterLabels.length
    ? `返回全部节点，保留筛选：${filterLabels.join("、")}`
    : "返回全部节点";

  if (isMobile) {
    return (
      <MobileDetail
        uuid={uuid}
        ready={nodeName != null}
        navigation={{ list, index, prev, next, goTo, goBack, backLabel }}
      />
    );
  }

  return (
    <>
      <div className="instance-headbar">
        <div className="instance-headbar-lead">
          <button
            type="button"
            className="instance-back-button"
            onClick={goBack}
            aria-label={backLabel}
          >
            <ArrowLeft size={15} strokeWidth={2} aria-hidden />
            <span className="instance-back-label">返回全部节点</span>
            {filterLabels.length > 0 && (
              <span className="instance-back-filters" aria-hidden>
                <span className="instance-back-filters-hint">保留筛选</span>
                {filterLabels.map((label, i) => (
                  <span key={label} className="instance-back-filters-item">
                    {i > 0 && <span className="instance-back-filters-sep">·</span>}
                    <span className="instance-back-chip">{label}</span>
                  </span>
                ))}
              </span>
            )}
          </button>
          {nodeName && (
            <nav className="instance-crumbs" aria-label="位置">
              <span>全部节点</span>
              {groupCrumb && (
                <>
                  <span className="instance-crumbs-sep">/</span>
                  <span>{groupCrumb}</span>
                </>
              )}
              <span className="instance-crumbs-sep">/</span>
              <span className="instance-crumbs-current" aria-current="page">
                {nodeName}
              </span>
            </nav>
          )}
        </div>

        {prev && next && index >= 0 && (
          <div className="instance-stepper" role="group" aria-label="切换节点">
            <button
              type="button"
              className="instance-stepper-button"
              onClick={() => goTo(prev)}
              aria-label={`上一台：${prev.name}（快捷键 J）`}
              title={`上一台：${prev.name}（J）`}
              aria-keyshortcuts="J"
            >
              <ChevronLeft size={15} strokeWidth={2} aria-hidden />
              <span className="instance-stepper-copy">
                <span className="instance-stepper-hint">上一台</span>
                <span className="instance-stepper-name">{prev.name}</span>
              </span>
            </button>
            <span className="instance-stepper-count" aria-live="polite">
              {index + 1} / {list.length}
            </span>
            <button
              type="button"
              className="instance-stepper-button is-primary"
              onClick={() => goTo(next)}
              aria-label={`下一台：${next.name}（快捷键 K）`}
              title={`下一台：${next.name}（K）`}
              aria-keyshortcuts="K"
            >
              <span className="instance-stepper-copy">
                <span className="instance-stepper-hint">下一台</span>
                <span className="instance-stepper-name">{next.name}</span>
              </span>
              <ChevronRight size={15} strokeWidth={2} aria-hidden />
            </button>
            <span className="instance-stepper-keys" aria-hidden>
              <kbd>J</kbd>
              <kbd>K</kbd>
            </span>
          </div>
        )}
      </div>
      {nodeName != null && <InstanceFocus uuid={uuid} nodes={list} onSelect={goTo} />}
    </>
  );
}
