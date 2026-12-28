import { useEffect, useRef, useState } from "react";

/** 来源面板渲染后定位摘录，返回时聚焦到原来的引用，避免跳到其他回答的同号标记。 */
export function useCitationJump() {
  const panel = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{ index: number; origin: HTMLButtonElement; messageId?: string | undefined }>();
  useEffect(() => {
    if (!target) return;
    const citation = panel.current?.querySelector<HTMLElement>(`[data-qa-citation="${target.index}"]`);
    citation?.focus({ preventScroll: true });
    citation?.scrollIntoView?.({ block: "nearest" });
  }, [target]);
  const jumpToCitation = (index: number, origin: HTMLButtonElement, messageId?: string) =>
    setTarget({ index, origin, messageId });
  const returnToAnswer = (index: number, messageId?: string) => {
    if (!target || target.index !== index || target.messageId !== messageId || !target.origin.isConnected) return;
    return () => {
      target.origin.focus({ preventScroll: true });
      target.origin.scrollIntoView?.({ block: "nearest" });
      setTarget(undefined);
    };
  };
  return { panel, jumpToCitation, returnToAnswer };
}
