import { Fragment } from "react";
import { citedSources, type Citation } from "./chatState";

/** 将不可信的回答文本按纯文本渲染；只有存在对应引用的 [n] 标记才渲染为按钮。 */
export function AnswerText({
  text,
  citations,
  activeIndex,
  onCite,
  onOpenCitation,
}: {
  text: string;
  citations: Citation[];
  activeIndex?: number | undefined;
  onCite: (index: number | undefined) => void;
  onOpenCitation?: (index: number, origin: HTMLButtonElement) => void;
}) {
  const available = new Map(citedSources(citations).map((source) => [source.index, source.title]));
  const parts = text.split(/(\[\d+\])/u);
  return (
    <p className="answer-text">
      {parts.map((part, i) => {
        const n = /^\[(\d+)\]$/u.exec(part)?.[1];
        const index = n === undefined ? NaN : Number(n);
        if (!Number.isSafeInteger(index) || index < 1 || !available.has(index)) return <Fragment key={i}>{part}</Fragment>;
        return (
          <button
            key={i}
            type="button"
            className={activeIndex === index ? "cite-mark active" : "cite-mark"}
            aria-label={`来源 ${index}`}
            title={`查看《${available.get(index)}》原文摘录`}
            onMouseEnter={() => onCite(index)}
            onMouseLeave={() => onCite(undefined)}
            onFocus={() => onCite(index)}
            onClick={(event) => { onCite(index); onOpenCitation?.(index, event.currentTarget); }}
          >
            [{index}]
          </button>
        );
      })}
    </p>
  );
}
