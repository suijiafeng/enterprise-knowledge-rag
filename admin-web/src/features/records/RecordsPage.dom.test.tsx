// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { RecordItem } from "../../api/client";
import { RecordsTable } from "./RecordsPage";

vi.mock("antd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd")>();
  return { ...actual, Grid: { ...actual.Grid, useBreakpoint: () => ({ md: false }) } };
});
afterEach(cleanup);

const item: RecordItem = { messageId: "m1", createdAt: "2026-12-03T02:00:00Z", own: true,
  question: "年假申请被退回后，如何补充申请材料并重新提交审批？", citationCount: 2, rating: "down", reason: "MISSING", comment: "请补充办理步骤",
  status: "open", rootCause: null, resolution: null, verificationCaseId: null, outcome: "complete", sourceAvailable: true, traceId: "t1" };

it("groups the full question and its handling actions together on a narrow screen", () => {
  const onClose = vi.fn(), onHistory = vi.fn(), onCandidate = vi.fn(), onTrace = vi.fn();
  render(<RecordsTable items={[item]} onStatus={vi.fn()} onClose={onClose} onHistory={onHistory} onCandidate={onCandidate} onTrace={onTrace} />);
  const card = within(screen.getByRole("article", { name: item.question! }));
  expect(card.getByText(item.question!)).toBeTruthy();
  expect(card.getByText("请补充办理步骤")).toBeTruthy();
  expect(card.getByLabelText("处理状态")).toBeTruthy();
  fireEvent.click(card.getByRole("button", { name: "处理记录" }));
  fireEvent.click(card.getByRole("button", { name: "加入评测候选" }));
  fireEvent.click(card.getByRole("button", { name: "查看轨迹" }));
  expect(onHistory).toHaveBeenCalledWith(item);
  expect(onCandidate).toHaveBeenCalledWith(item);
  expect(onTrace).toHaveBeenCalledWith(item);
});

it("keeps unavailable question text and source warnings intact on a narrow screen", () => {
  const hidden = { ...item, own: false, question: null, sourceAvailable: false };
  render(<RecordsTable items={[hidden]} onStatus={vi.fn()} onClose={vi.fn()} onHistory={vi.fn()} onCandidate={vi.fn()} />);
  const card = within(screen.getByRole("article", { name: "无权查看他人问答正文" }));
  expect(card.getByText("无权查看他人问答正文")).toBeTruthy();
  expect(card.getByText("来源已失效")).toBeTruthy();
  expect((card.getByRole("button", { name: "加入评测候选" }) as HTMLButtonElement).disabled).toBe(true);
});
