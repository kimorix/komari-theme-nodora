import { useEffect, useSyncExternalStore } from "react";
import { usePublicConfig } from "@/features/settings/usePublicConfig";

const FALLBACK_TITLE = "Komari-Theme-Nodora";
const FALLBACK_DESCRIPTION = "A Komari monitor theme.";

function updateMeta(selector: string, attr: "content", value: string) {
  const element = document.querySelector<HTMLMetaElement>(selector);
  if (element) {
    element[attr] = value;
  }
}

// 页面级标题前缀（如详情页的节点名）。单独一个小 store，避免子页面先写 document.title、
// 随后 AppShell 的 effect（父组件 effect 晚于子组件执行）又把它覆盖回站点名。
let pageTitle: string | null = null;
const titleListeners = new Set<() => void>();

function subscribePageTitle(listener: () => void) {
  titleListeners.add(listener);
  return () => titleListeners.delete(listener);
}

const getPageTitle = () => pageTitle;

function setPageTitle(next: string | null) {
  if (pageTitle === next) {
    return;
  }
  pageTitle = next;
  titleListeners.forEach((listener) => listener());
}

function composeDocumentTitle(prefix: string | null | undefined, siteName: string) {
  const trimmed = prefix?.trim();
  return trimmed ? `${trimmed} · ${siteName}` : siteName;
}

/** 页面挂载期间把标题设为「prefix · 站点名」，卸载或 prefix 为空时还原为站点名。 */
export function usePageTitle(prefix: string | null | undefined) {
  const value = prefix?.trim() || null;
  useEffect(() => {
    setPageTitle(value);
    return () => setPageTitle(null);
  }, [value]);
}

export function useSiteMetadata() {
  const { data: config } = usePublicConfig();
  const titlePrefix = useSyncExternalStore(subscribePageTitle, getPageTitle, getPageTitle);

  useEffect(() => {
    const siteName = config?.sitename?.trim() || FALLBACK_TITLE;
    document.title = composeDocumentTitle(titlePrefix, siteName);
  }, [config?.sitename, titlePrefix]);

  useEffect(() => {
    const siteName = config?.sitename?.trim() || FALLBACK_TITLE;
    const description = config?.description?.trim() || FALLBACK_DESCRIPTION;

    updateMeta('meta[name="apple-mobile-web-app-title"]', "content", siteName);
    updateMeta('meta[property="og:title"]', "content", siteName);
    updateMeta('meta[name="twitter:title"]', "content", siteName);
    updateMeta('meta[name="description"]', "content", description);
    updateMeta('meta[property="og:description"]', "content", description);
    updateMeta('meta[name="twitter:description"]', "content", description);
  }, [config?.sitename, config?.description]);
}
