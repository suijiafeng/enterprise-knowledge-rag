import type { ChunkDraft, ChunkView } from "../../api/client";

export interface EditableChunk extends ChunkDraft {
  key: string;
}

export function fromServer(chunks: ChunkView[]): EditableChunk[] {
  return chunks.map((chunk) => ({
    key: chunk.id,
    text: chunk.text,
    startOffset: chunk.startOffset,
    endOffset: chunk.endOffset,
  }));
}

/** 在正文下标处拆开，并把源文偏移按字数比例切开。切点必须落在正文中间。 */
export function splitChunk(chunk: EditableChunk, at: number): [EditableChunk, EditableChunk] | null {
  if (/[\uDC00-\uDFFF]/.test(chunk.text.charAt(at))) at++;
  if (at <= 0 || at >= chunk.text.length) return null;
  if (!chunk.text.slice(0, at).trim() || !chunk.text.slice(at).trim()) return null;
  const span = chunk.endOffset - chunk.startOffset;
  const mid = chunk.startOffset + Math.max(1, Math.min(span - 1, Math.round(span * (at / chunk.text.length))));
  if (mid <= chunk.startOffset || mid >= chunk.endOffset) return null;
  return [
    { key: `${chunk.key}-a`, text: chunk.text.slice(0, at), startOffset: chunk.startOffset, endOffset: mid },
    { key: `${chunk.key}-b`, text: chunk.text.slice(at), startOffset: mid, endOffset: chunk.endOffset },
  ];
}

export function mergeChunks(left: EditableChunk, right: EditableChunk): EditableChunk {
  const [first, second] = left.startOffset <= right.startOffset ? [left, right] : [right, left];
  const gap = second.startOffset - first.endOffset;
  // 等长占位让后续拆分仍对应原文。服务端按原文还原空白，单块最长 8000 字。
  const separator = gap > 0 ? "\n".repeat(Math.min(gap, 8000)) : "";
  return {
    key: `${left.key}+${right.key}`,
    text: first.text + separator + second.text.slice(Math.max(0, -gap)),
    startOffset: Math.min(left.startOffset, right.startOffset),
    endOffset: Math.max(left.endOffset, right.endOffset),
  };
}

export function toDrafts(chunks: EditableChunk[]): ChunkDraft[] {
  return chunks.map(({ text, startOffset, endOffset }) => ({ text, startOffset, endOffset }));
}
