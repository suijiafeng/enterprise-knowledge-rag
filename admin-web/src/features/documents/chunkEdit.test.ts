import { describe, expect, it } from "vitest";
import { mergeChunks, splitChunk, type EditableChunk } from "./chunkEdit";

const chunk: EditableChunk = { key: "c", text: "甲乙丙丁", startOffset: 10, endOffset: 14 };

describe("chunk editing", () => {
  it("splits inside the text and the source span", () => {
    const parts = splitChunk(chunk, 2);
    expect(parts).toEqual([
      { key: "c-a", text: "甲乙", startOffset: 10, endOffset: 12 },
      { key: "c-b", text: "丙丁", startOffset: 12, endOffset: 14 },
    ]);
    expect(splitChunk(chunk, 0)).toBeNull();
    expect(splitChunk(chunk, 4)).toBeNull();
  });

  it("merges adjacent chunks into one span", () => {
    const [left, right] = splitChunk(chunk, 2)!;
    expect(mergeChunks(left, right)).toMatchObject({ text: "甲乙丙丁", startOffset: 10, endOffset: 14 });
  });

  it("does not duplicate overlapping source characters when merging", () => {
    const right = { key: "r", text: "丙丁戊己", startOffset: 12, endOffset: 16 };
    const merged = mergeChunks(chunk, right);
    expect(merged.text).toBe("甲乙丙丁戊己");
    expect(splitChunk(merged, 3)?.[1]).toMatchObject({ text: "丁戊己", startOffset: 13, endOffset: 16 });
  });

  it("keeps a separator when the source contains a gap between paragraphs", () => {
    const right = { key: "r", text: "戊己庚辛壬癸子", startOffset: 17, endOffset: 24 };
    const merged = mergeChunks(chunk, right);
    const parts = splitChunk(merged, Math.floor(merged.text.length / 2))!;
    expect(parts[0]).toMatchObject({ text: "甲乙丙丁\n\n\n", startOffset: 10, endOffset: 17 });
    expect(parts[1]).toMatchObject({ text: right.text, startOffset: 17, endOffset: 24 });
  });

  it("keeps the full range when a split fragment overlaps a larger following chunk", () => {
    const right = { key: "r", text: "乙丙丁戊己", startOffset: 11, endOffset: 16 };
    const last = splitChunk(chunk, 2)![1];
    expect(mergeChunks(last, right)).toMatchObject({ text: right.text, startOffset: 11, endOffset: 16 });
  });
});
