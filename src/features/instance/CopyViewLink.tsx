import { useEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";

/** “已复制”停留的时间。 */
const COPIED_FEEDBACK_MS = 1600;

/** 复制当前网址：标签页与时间范围都写在网址里，复制即可分享当前视图。 */
export function CopyViewLink() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="instance-share-link"
        data-copied={copied ? "true" : "false"}
        aria-label={copied ? "已复制" : "复制视图链接"}
        onClick={() => void copy()}
        title="当前标签页与时间范围已写入网址，复制即可分享当前视图"
      >
        {copied ? <Check size={13} strokeWidth={2.2} aria-hidden /> : <Link2 size={13} strokeWidth={2} aria-hidden />}
        <span>{copied ? "已复制" : "复制视图链接"}</span>
      </button>
      {/* ≤640px 时文字 span 被 CSS 藏掉，按钮只剩图标：aria-label 兜底无障碍名；
          复制成功只换文字/data-copied 时读屏用户得不到反馈，这里单独宣告一次。 */}
      <span className="sr-only" role="status">
        {copied ? "已复制" : ""}
      </span>
    </>
  );
}
