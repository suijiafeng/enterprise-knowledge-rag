// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RetrievalDebugPage } from "./RetrievalDebugPage";
import { debugFixture, type DebugTrace } from "./fixtures";

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const duplicateSeqTrace: DebugTrace = {
  ...debugFixture,
  candidates: [
    {
      chunkId: "chunk-a",
      chunk: "#000",
      document: "员工手册",
      version: "v2",
      heading: "年假",
      context: "员工手册 › 年假",
      startOffset: 0,
      endOffset: 24,
      text: "正式员工按司龄享受年假。",
      vector: 0.92,
      lexical: 0.85,
      fused: 0.032,
      rerank: 0.88,
      finalRank: 1,
      usage: "none",
    },
    {
      chunkId: "chunk-b",
      chunk: "#000",
      document: "差旅标准",
      version: "v1",
      heading: "住宿",
      context: "差旅标准 › 住宿",
      startOffset: 10,
      endOffset: 42,
      text: "<img src=x onerror=alert(1)> 差旅按城市分级。",
      vector: 0.71,
      lexical: 0.4,
      fused: 0.021,
      rerank: 0.61,
      finalRank: 2,
      usage: "none",
    },
  ],
};

describe("RetrievalDebugPage chunk inspection", () => {
  it("expands only the selected candidate even when two documents share the same chunk sequence", () => {
    render(<RetrievalDebugPage trace={duplicateSeqTrace} live embedded />);
    const expandButtons = screen.getAllByRole("button", { name: /展开行|Expand row/ });
    expect(expandButtons).toHaveLength(2);
    fireEvent.click(expandButtons[0]!);
    expect(screen.getByText("员工手册 › 年假")).toBeTruthy();
    expect(screen.getByText("[0, 24)")).toBeTruthy();
    expect(screen.getByText("正式员工按司龄享受年假。")).toBeTruthy();
    expect(screen.queryByText("差旅标准 › 住宿")).toBeNull();
  });

  it("allows clicking anywhere on an expandable row to toggle details without breaking text selection", () => {
    render(<RetrievalDebugPage trace={duplicateSeqTrace} live embedded />);
    fireEvent.click(screen.getByText("员工手册"));
    expect(screen.getByText("正式员工按司龄享受年假。")).toBeTruthy();

    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "员工手册" } as Selection);
    fireEvent.click(screen.getByText("员工手册"));
    expect(screen.getByText("正式员工按司龄享受年假。")).toBeTruthy();

    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "" } as Selection);
    fireEvent.click(screen.getByText("员工手册"));
    expect(screen.queryByText("正式员工按司龄享受年假。")).toBeNull();
  });

  it("hides the unused usage column in live retrieval debug mode while keeping it in sample mode, and omits decorative stage dots", () => {
    const { container, rerender } = render(<RetrievalDebugPage trace={duplicateSeqTrace} live embedded />);
    expect(screen.queryByRole("columnheader", { name: "入选" })).toBeNull();
    expect(container.querySelector(".stage-dot")).toBeNull();

    rerender(<RetrievalDebugPage trace={debugFixture} />);
    expect(screen.getByRole("columnheader", { name: "入选" })).toBeTruthy();
    expect(container.querySelector(".stage-dot")).toBeNull();
  });

  it("renders relative stage latency bars and primary score micro-bars without faking skipped scores", () => {
    const { container, rerender } = render(<RetrievalDebugPage trace={duplicateSeqTrace} live embedded />);
    // duplicateSeqTrace 启用了重排，微条应落在重排分（0.88 / 0.61）上
    const rerankBars = [...container.querySelectorAll<HTMLElement>(".score-bar-fill")].map((el) => el.style.width);
    expect(rerankBars).toEqual(["88%", "61%"]);
    // 耗时条仅在执行过的阶段填充，并标出耗时最高阶段
    expect(container.querySelectorAll(".stage-bar-fill").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".stage-bar-peak")).toHaveLength(1);

    // 示例轨迹关闭重排（rerank 全为 null），微条自动落在向量分上，绝不给跳过阶段画条
    rerender(<RetrievalDebugPage trace={debugFixture} />);
    const vectorBars = [...container.querySelectorAll<HTMLElement>(".score-bar-fill")].map((el) => el.style.width);
    expect(vectorBars).toEqual(["87%", "81%", "76%", "69%", "62%", "58%"]);
  });

  it("renders untrusted chunk text as plain text without injecting HTML", () => {
    const { container } = render(<RetrievalDebugPage trace={duplicateSeqTrace} live embedded />);
    const expandButtons = screen.getAllByRole("button", { name: /展开行|Expand row/ });
    fireEvent.click(expandButtons[1]!);
    expect(screen.getByText("<img src=x onerror=alert(1)> 差旅按城市分级。")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });
});
