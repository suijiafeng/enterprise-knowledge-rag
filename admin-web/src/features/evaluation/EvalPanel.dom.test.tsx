// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConfigProvider } from "antd";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient, type EvalRun, type EvalSettings } from "../../api/client";
import { EvalPanel } from "./EvalPanel";

// These interaction tests need two saved runs; full example answers and charts are covered separately.
const runs: EvalRun[] = [3, 5].map((k, index) => ({
  id: `run-${index}`, k, model: null, createdAt: `2030-01-0${index + 1}T00:00:00Z`, results: [],
  summary: { cases: 0, evaluated: 0, prepFailed: 0, notApplicable: 0, hit: { num: 0, den: 0 },
    recall: { num: 0, den: 0 }, recallMacro: null, p95Ms: null },
}));
const settings: EvalSettings = { chunkStrategy: "fixed-overlap", chunkMaxChars: 800, chunkOverlap: 100, rerankEnabled: false,
  rerank: "本地评测", maxK: 30, defaultContextChunks: 5, maxContextChunks: 10, chatConfigured: false, chatModel: null };
const clientWith = (overrides: Partial<ApiClient> = {}) => ({ evalRuns: vi.fn(async () => runs), evalSettings: vi.fn(async () => settings), ...overrides } as ApiClient);
const renderPanel = (client: ApiClient) => render(<ConfigProvider theme={{ token: { motion: false } }}>
  <EvalPanel client={client} kbId="kb" cases={[]} refreshKey={0} />
</ConfigProvider>);
afterEach(cleanup);
async function select(label: string, index: number) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  const option = await waitFor(() => {
    const element = document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden):not([class*="-leave"]) .ant-select-item-option')[index];
    expect(element).toBeTruthy();
    return element!;
  });
  fireEvent.click(option);
}

describe("evaluation run controls", () => {
  it("keeps comparison selectors available when both sides temporarily use the same run", async () => {
    renderPanel(clientWith());
    await screen.findByLabelText("对比右侧运行");
    await select("对比右侧运行", 0);
    expect(screen.getByText("需要两次不同的运行")).toBeTruthy();
    expect(screen.queryByLabelText("对比右侧运行")).not.toBeNull();
    await select("对比左侧运行", 1);
    expect(screen.queryByText("需要两次不同的运行")).toBeNull();
  });

  it("does not announce an empty history while runs are still loading and retries a failed read", async () => {
    let reject!: (error: Error) => void;
    const client = clientWith({ evalRuns: vi.fn().mockImplementationOnce(() => new Promise<EvalRun[]>((_, r) => { reject = r; })).mockResolvedValue(runs) });
    renderPanel(client);
    expect(screen.queryByText("尚无评测运行")).toBeNull();
    await act(async () => reject(new ApiError(503, "UNAVAILABLE", "运行记录暂不可用")));
    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
    expect(await screen.findByLabelText("对比右侧运行")).toBeTruthy();
  });

  it("offers focusable run and detail selectors instead of mouse-only rows", async () => {
    const results = ["虚构问题甲", "虚构问题乙"].map((question, index) => ({ caseId: `case-${index}`, question,
      label: "answerable", mappingFailed: false, hit: false, evidenceHit: 0, evidenceTotal: 1, latencyMs: 1 }));
    const detailedRuns = runs.map(run => ({ ...run, results, summary: { ...run.summary, cases: 2, evaluated: 2,
      hit: { num: 0, den: 2 }, recall: { num: 0, den: 2 }, recallMacro: 0, p95Ms: 1 } }));
    renderPanel(clientWith({ evalRuns: vi.fn(async () => detailedRuns) }));
    await screen.findByLabelText("对比右侧运行");
    const buttons = screen.getAllByRole("button", { name: /^查看运行/ });
    expect(buttons).toHaveLength(2);
    buttons[1]!.focus();
    expect(document.activeElement).toBe(buttons[1]);
    fireEvent.click(buttons[1]!);
    expect(buttons[1]!.getAttribute("aria-pressed")).toBe("true");
    const result = screen.getByRole("button", { name: results[1]!.question });
    fireEvent.click(result);
    expect(result.getAttribute("aria-pressed")).toBe("true");
  });

  it("omits a previous judge choice when generation has been turned off", async () => {
    const execute = vi.fn(async () => runs[0]!);
    renderPanel(clientWith({ runEvaluation: execute }));
    await screen.findByLabelText("对比右侧运行");
    fireEvent.click(screen.getByRole("checkbox", { name: "同时生成回答" }));
    fireEvent.mouseDown(screen.getByLabelText("评审方式"));
    fireEvent.click(await screen.findByText("模拟评审（词面）", { selector: '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content' }));
    fireEvent.click(screen.getByRole("checkbox", { name: "同时生成回答" }));
    fireEvent.click(screen.getByRole("button", { name: "运行评测" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith("kb", { k: 5 }));
  });

  it("keeps run failures on the explicit run action rather than offering a misleading read retry", async () => {
    const client = clientWith({ runEvaluation: vi.fn().mockRejectedValue(new ApiError(503, "DEPENDENCY_UNAVAILABLE", "本地评测执行失败")) });
    renderPanel(client);
    await screen.findByLabelText("对比右侧运行");
    fireEvent.click(screen.getByRole("button", { name: "运行评测" }));
    await screen.findByText("本地评测执行失败");
    expect(screen.queryByRole("button", { name: /重\s*试/ })).toBeNull();
    expect((screen.getByRole("button", { name: /运行评测/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
