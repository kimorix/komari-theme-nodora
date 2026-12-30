import * as React from "react";
import { buildSegmentDoneAnnouncement } from "./ipProfileSegment";

/** 首次出现的值不算变化，之后每次变化回调一次。 */
function useOnChange<T>(value: T, onChange: (value: T, previous: T) => void) {
  const previousRef = React.useRef(value);
  React.useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = value;
    if (previous !== value) {
      onChange(value, previous);
    }
  }, [onChange, value]);
}

interface AnnouncerInput {
  done: boolean;
  unknownCount: number;
  lastUpdate: { changed: number } | null;
  /** 当前格的读屏文案；方向键移动时跟随播报。 */
  activeText: string;
}

/**
 * C 段网格唯一的播报区内容：扫描完成、重扫结果、当前格跟随。
 * seq 变化时重建播报节点，同样的文案也会再读一次；逐格进度太吵，不播报。
 */
export function useSegmentAnnouncer({
  done,
  unknownCount,
  lastUpdate,
  activeText,
}: AnnouncerInput) {
  const [announcement, setAnnouncement] = React.useState({ text: "", seq: 0 });
  const announce = React.useCallback((text: string) => {
    setAnnouncement((prev) => ({ text, seq: prev.seq + 1 }));
  }, []);

  const announceUpdate = React.useCallback(
    (update: typeof lastUpdate) => {
      if (update) {
        announce(
          update.changed > 0 ? `C 段已更新，${update.changed} 格有变化` : "C 段已更新，无变化",
        );
      }
    },
    [announce],
  );
  const announceDone = React.useCallback(
    (isDone: boolean) => {
      if (isDone) {
        announce(buildSegmentDoneAnnouncement(unknownCount));
      }
    },
    [announce, unknownCount],
  );

  useOnChange(done, announceDone);
  // 重扫时两者同时变化：后播的“N 格有变化”更有用，放在后面覆盖“已扫完”。
  useOnChange(lastUpdate, announceUpdate);
  useOnChange(activeText, announce);

  return announcement;
}
