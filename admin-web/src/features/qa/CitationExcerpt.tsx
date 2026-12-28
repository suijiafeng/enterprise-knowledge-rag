import { Button } from "antd";
import type { ReactNode } from "react";
import type { Citation } from "./chatState";

export function CitationExcerpt({ citation, activeIndex, back, children }: {
  citation: Citation & { index: number };
  activeIndex: number | undefined;
  back: (() => void) | undefined;
  children?: ReactNode;
}) {
  const active = activeIndex === undefined ? !!back : activeIndex === citation.index;
  return (
    <div data-qa-citation={citation.index} tabIndex={-1}
      className={active ? "source-card active" : "source-card"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && back) back();
      }}>
      <div className="source-head">
        <span className="chunk-seq">[{citation.index}]</span>
        <span className="source-title">{citation.title}</span>
      </div>
      <blockquote className="chunk-text">{citation.excerpt}</blockquote>
      {(children || back) && (
        <div className="source-actions">
          {children}
          {back && (
            <Button type="link" size="small" onClick={back} title="返回回答 (Esc)" aria-keyshortcuts="Escape">
              返回回答
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
