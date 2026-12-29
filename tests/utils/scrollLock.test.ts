import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDialogAndUnlock, lockBodyScroll } from "@/utils/scrollLock";

function fakeDocument() {
  return { body: { style: { overflow: "" } } };
}

describe("lockBodyScroll", () => {
  let doc: ReturnType<typeof fakeDocument>;

  beforeEach(() => {
    doc = fakeDocument();
    vi.stubGlobal("document", doc);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("加锁后 overflow 是 hidden，解锁后恢复原值", () => {
    const unlock = lockBodyScroll();
    expect(doc.body.style.overflow).toBe("hidden");
    unlock();
    expect(doc.body.style.overflow).toBe("");
  });

  it("原值不是空时恢复原值", () => {
    doc.body.style.overflow = "auto";
    const unlock = lockBodyScroll();
    expect(doc.body.style.overflow).toBe("hidden");
    unlock();
    expect(doc.body.style.overflow).toBe("auto");
  });

  it("重复加锁：解一次仍锁住，全部解开才恢复", () => {
    const unlockA = lockBodyScroll();
    const unlockB = lockBodyScroll();
    unlockA();
    expect(doc.body.style.overflow).toBe("hidden");
    unlockB();
    expect(doc.body.style.overflow).toBe("");
  });

  it("两个锁重叠：先解的那个不提前放开", () => {
    const unlockA = lockBodyScroll();
    const unlockB = lockBodyScroll();
    unlockB();
    expect(doc.body.style.overflow).toBe("hidden");
    unlockA();
    expect(doc.body.style.overflow).toBe("");
  });

  it("解锁函数重复调用只算一次", () => {
    const unlockA = lockBodyScroll();
    const unlockB = lockBodyScroll();
    unlockA();
    unlockA();
    expect(doc.body.style.overflow).toBe("hidden");
    unlockB();
    expect(doc.body.style.overflow).toBe("");
  });

  it("没有 document 时返回空操作，不抛错", () => {
    vi.unstubAllGlobals();
    const unlock = lockBodyScroll();
    expect(() => unlock()).not.toThrow();
  });
});

describe("closeDialogAndUnlock（F054：Esc 已关 dialog 时 unlock 必须执行）", () => {
  function fakeDialog(open: boolean, closeImpl?: () => void) {
    let calls = 0;
    return {
      open,
      calls: () => calls,
      close: () => {
        calls += 1;
        closeImpl?.();
      },
    };
  }

  it("正常关闭：调 close() 后解锁", () => {
    const dialog = fakeDialog(true);
    let unlocked = false;
    closeDialogAndUnlock(dialog, () => {
      unlocked = true;
    });
    expect(dialog.calls()).toBe(1);
    expect(unlocked).toBe(true);
  });

  it("Esc 已关 dialog：不调 close()，仍解锁", () => {
    const dialog = fakeDialog(false);
    let unlocked = false;
    closeDialogAndUnlock(dialog, () => {
      unlocked = true;
    });
    expect(dialog.calls()).toBe(0);
    expect(unlocked).toBe(true);
  });

  it("close() 抛 InvalidStateError：unlock 仍执行，错误继续抛出", () => {
    const dialog = fakeDialog(true, () => {
      throw new DOMException("InvalidStateError", "InvalidStateError");
    });
    let unlocked = false;
    expect(() => closeDialogAndUnlock(dialog, () => {
      unlocked = true;
    })).toThrow("InvalidStateError");
    expect(unlocked).toBe(true);
  });

  it("dialog 为空：unlock 仍执行", () => {
    let unlocked = false;
    closeDialogAndUnlock(null, () => {
      unlocked = true;
    });
    expect(unlocked).toBe(true);
  });
});

