import { useEffect, useRef, useState } from "react";

/** Wait until the selected answer (or an opened sources panel) has rendered. */
export function useCitationJump() {
  const panel = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{ index: number }>();
  useEffect(() => {
    if (!target) return;
    const citation = panel.current?.querySelector<HTMLElement>(`[data-qa-citation="${target.index}"]`);
    citation?.focus({ preventScroll: true });
    citation?.scrollIntoView?.({ block: "nearest" });
  }, [target]);
  return { panel, jumpToCitation: (index: number) => setTarget({ index }) };
}
