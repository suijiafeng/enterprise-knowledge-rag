// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient, type ConfigOverview, type DocumentInfo, type EligibilityItem, type TraceResult } from "../../api/client";
import { LiveDebug } from "./LiveDebug";

const cand = (chunkId: string, title: string, rank: number, versionLabel = "v1", text = "正文片段") => ({
  chunkId, documentId: "d", title, versionId: `ver-${versionLabel}`, versionLabel, seq: rank,
  heading: "章节", context: `${title} › 章节`, startOffset: 0, endOffset: text.length, text, score: 0.9, rank,
});
const overview = { published: null, candidate: null, history: [], defaults: { retrievalK: 8, contextChunks: 5, handoffChannel: "", maxContextChunks: 10 } } as unknown as ConfigOverview;
const docsFixture: DocumentInfo[] = [{
  id: "d1",
  title: "员工手册",
  createdAt: "2026-01-01T00:00:00Z",
  versions: [
    { id: "ver-v1", versionLabel: "v1", effectiveFrom: "2025-12-31T16:00:00Z", effectiveUntil: "2026-12-31T16:00:00Z", approved: true, published: true, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
    { id: "ver-v2", versionLabel: "v2", effectiveFrom: "2026-12-31T16:00:00Z", effectiveUntil: null, approved: true, published: true, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
  ],
}];

afterEach(cleanup);

function pickQueryTime(value: string) {
  const picker = screen.getByLabelText("查询时点");
  fireEvent.mouseDown(picker);
  fireEvent.change(picker, { target: { value } });
  fireEvent.keyDown(picker, { key: "Enter", code: "Enter" });
}

describe("LiveDebug re-run", () => {
  it("keeps the previous run of the same question as the baseline and shows what changed", async () => {
    const results: TraceResult[] = [
      { traceId: "t1", question: "年假有几天", at: "2026-10-15T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [],
        candidates: [cand("a", "员工手册", 1)] },
      { traceId: "t2", question: "年假有几天", at: "2026-10-15T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [],
        candidates: [cand("a", "员工手册", 1), cand("b", "差旅标准", 2)] },
    ];
    const retrievalDebug = vi.fn(async () => results.shift()!);
    const client = { config: vi.fn(async () => overview), retrievalDebug } as unknown as ApiClient;
    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" />);
    fireEvent.change(screen.getByLabelText("调试问题"), { target: { value: "年假有几天" } });
    expect(screen.queryByText("运行说明")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /运\s*行\s*检\s*索/ }));
    const rerun = await screen.findByRole("button", { name: /重新运行检索/ });
    // 第一次运行结束后按钮才可再次点击（运行中为加载态）。
    await waitFor(() => expect(rerun.className).not.toContain("ant-btn-loading"));
    expect(screen.queryByText(/对比 · 基线/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /重新运行检索/ }));
    await waitFor(() => expect(screen.getByText(/对比 · 基线/)).toBeTruthy());
    expect(screen.getByText("新增")).toBeTruthy();
    expect(retrievalDebug).toHaveBeenCalledTimes(2);
  });

  it("interprets query time in businessTimeZone regardless of host TZ, passes exact UTC ISO, and compares across timestamps", async () => {
    const eligibility = vi.fn(async (_kbId: string, at?: string): Promise<EligibilityItem[]> =>
      at === "2027-01-01T00:00:00.000Z"
        ? [{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "ver-v2" }]
        : [{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "ver-v1" }]);
    const retrievalDebug = vi.fn(async (_kbId: string, question: string, _k?: number, _cv?: number, at?: string): Promise<TraceResult> =>
      at === "2027-01-01T00:00:00.000Z"
        ? { traceId: "t-future", question, at, embeddingModel: "m", dimension: 4, configVersion: 0, stages: [], candidates: [cand("c-v2", "员工手册", 1, "v2", "2027 版年假为 10 天")] }
        : { traceId: "t-now", question, at: "2026-06-01T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [], candidates: [cand("c-v1", "员工手册", 1, "v1", "2026 版年假为 5 天")] });
    const client = {
      config: vi.fn(async () => overview),
      documents: vi.fn(async () => docsFixture),
      eligibility,
      retrievalDebug,
    } as unknown as ApiClient;

    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" businessTimeZone="Asia/Shanghai" />);
    expect((screen.getByLabelText("查询时点") as HTMLInputElement).placeholder).toContain("Asia/Shanghai");
    await waitFor(() => expect(eligibility).toHaveBeenCalledWith("kb1", undefined));

    fireEvent.change(screen.getByLabelText("调试问题"), { target: { value: "年假有几天" } });
    fireEvent.click(screen.getByRole("button", { name: /运\s*行\s*检\s*索/ }));
    const rerun = await screen.findByRole("button", { name: /重新运行检索/ });
    await waitFor(() => expect(rerun.className).not.toContain("ant-btn-loading"));
    expect(retrievalDebug).toHaveBeenLastCalledWith("kb1", "年假有几天", 8, undefined, undefined);

    // 2027-01-01 08:00 (Asia/Shanghai) === 2027-01-01T00:00:00.000Z，不受本机 TZ 影响。
    pickQueryTime("2027-01-01 08:00");

    await waitFor(() => expect(eligibility).toHaveBeenLastCalledWith("kb1", "2027-01-01T00:00:00.000Z"));
    fireEvent.click(screen.getByRole("button", { name: /重新运行检索/ }));
    const compareTitle = await screen.findByText(/对比 · 基线/);
    expect(retrievalDebug.mock.calls[1]![4]).toBe("2027-01-01T00:00:00.000Z");
    expect(compareTitle.textContent).toContain("2026-06-01 08:00:00");
    expect(compareTitle.textContent).toContain("2027-01-01 08:00:00");
    expect(screen.getByText("落选")).toBeTruthy();
    expect(screen.getByText("新增")).toBeTruthy();
    const compareCard = compareTitle.closest(".ant-card");
    expect(compareCard?.querySelector(".ant-tag-green")).toBeNull();
    expect(compareCard?.querySelector(".ant-tag-orange")).toBeNull();
  });

  it("does not overwrite a newly chosen query time's eligibility when an older retrieval finishes, and updates eligibilityAt atomically", async () => {
    let resolveRun!: (r: TraceResult) => void;
    let resolveFutureEligibility!: (items: EligibilityItem[]) => void;
    const eligibility = vi.fn((_kbId: string, at?: string) => {
      if (at === "2027-01-01T00:00:00.000Z") {
        return new Promise<EligibilityItem[]>((r) => { resolveFutureEligibility = r; });
      }
      return Promise.resolve<EligibilityItem[]>([{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "ver-v1" }]);
    });
    const retrievalDebug = vi.fn(() => new Promise<TraceResult>((r) => { resolveRun = r; }));
    const client = {
      config: vi.fn(async () => overview),
      documents: vi.fn(async () => docsFixture),
      eligibility,
      retrievalDebug,
    } as unknown as ApiClient;

    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" businessTimeZone="Asia/Shanghai" />);
    await waitFor(() => expect(screen.getByText("可检索 1")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "展开效力明细" }));
    expect(screen.getByText("v1")).toBeTruthy();

    // 在当前时刻发起慢检索
    fireEvent.change(screen.getByLabelText("调试问题"), { target: { value: "年假有几天" } });
    fireEvent.click(screen.getByRole("button", { name: /运\s*行\s*检\s*索/ }));
    await waitFor(() => expect(retrievalDebug).toHaveBeenCalledTimes(1));

    // 检索尚未返回时，用户切换查询时点到 2027-01-01 08:00
    pickQueryTime("2027-01-01 08:00");
    await waitFor(() => expect(eligibility).toHaveBeenCalledWith("kb1", "2027-01-01T00:00:00.000Z"));
    // 新时点请求尚未完成前，标题仍与旧数据 v1 保持一致（仍是「当前时刻」而非「2027-01-01 08:00:00」）
    expect(screen.getByText("当前时刻")).toBeTruthy();
    expect(screen.queryByText("2027-01-01 08:00:00")).toBeNull();

    // 旧检索返回：不得再用旧时刻覆盖用户已切换到的 2027 时点
    resolveRun({ traceId: "t-old", question: "年假有几天", at: "2026-06-01T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [], candidates: [cand("c1", "员工手册", 1)] });
    await waitFor(() => expect(screen.getByRole("button", { name: /重新运行检索/ }).className).not.toContain("ant-btn-loading"));
    expect(eligibility).not.toHaveBeenCalledWith("kb1", "2026-06-01T00:00:00Z");

    // 2027 效力响应到达后，标题与表格原子更新
    resolveFutureEligibility([{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "ver-v2" }]);
    await waitFor(() => expect(screen.getByText("2027-01-01 08:00:00")).toBeTruthy());
    expect(screen.getByText("v2")).toBeTruthy();
  });

  it("keeps an in-flight config load alive when refreshing eligibility", async () => {
    let resolveConfig!: (c: ConfigOverview) => void;
    const configWithVersion = {
      ...overview,
      published: { version: 1 },
      history: [{ version: 1 }],
    } as unknown as ConfigOverview;
    const client = {
      config: vi.fn(() => new Promise<ConfigOverview>((r) => { resolveConfig = r; })),
      documents: vi.fn(async () => docsFixture),
      eligibility: vi.fn(async () => [{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE" as const, versionId: "ver-v1" }]),
      retrievalDebug: vi.fn(),
    } as unknown as ApiClient;

    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" businessTimeZone="Asia/Shanghai" />);
    await waitFor(() => expect(screen.getByText("可检索 1")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /重新检测效力/ }));
    resolveConfig(configWithVersion);

    fireEvent.mouseDown(screen.getByLabelText("检索配置"));
    expect(await screen.findByText("配置版本 1（生效中）")).toBeTruthy();
  });

  it("omits k when cleared and hides the comparison table when both runs return zero candidates", async () => {
    const emptyRun = (id: string): TraceResult => ({
      traceId: id, question: "空查询", at: "2026-06-01T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [], candidates: [],
    });
    const retrievalDebug = vi.fn()
      .mockResolvedValueOnce(emptyRun("t-e1"))
      .mockResolvedValueOnce(emptyRun("t-e2"));
    const client = {
      config: vi.fn(async () => overview),
      documents: vi.fn(async () => []),
      eligibility: vi.fn(async () => [{ documentId: "d1", title: "员工手册", outcome: "NO_EVIDENCE" as const, versionId: null }]),
      retrievalDebug,
    } as unknown as ApiClient;

    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" businessTimeZone="Asia/Shanghai" />);
    fireEvent.change(screen.getByLabelText("召回数量 K"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("调试问题"), { target: { value: "空查询" } });
    fireEvent.click(screen.getByRole("button", { name: /运\s*行\s*检\s*索/ }));
    const rerun = await screen.findByRole("button", { name: /重新运行检索/ });
    await waitFor(() => expect(rerun.className).not.toContain("ant-btn-loading"));
    expect(retrievalDebug).toHaveBeenCalledWith("kb1", "空查询", undefined, undefined, undefined);

    fireEvent.click(rerun);
    await waitFor(() => expect(retrievalDebug).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/对比 · 基线/)).toBeNull();
  });

  it("expands eligibility diagnosis automatically when retrieval returns zero candidates and drops stale eligibility on kb switch", async () => {
    let resolveKb1!: (items: EligibilityItem[]) => void;
    const eligibility = vi.fn((kbId: string) => {
      if (kbId === "kb1") return new Promise<EligibilityItem[]>((r) => { resolveKb1 = r; });
      return Promise.resolve<EligibilityItem[]>([{ documentId: "d2", title: "新库制度", outcome: "INDEX_NOT_READY", versionId: null }]);
    });
    const retrievalDebug = vi.fn(async (): Promise<TraceResult> => ({
      traceId: "t-empty", question: "报销标准", at: "2026-06-01T00:00:00Z", embeddingModel: "m", dimension: 4, configVersion: 0, stages: [], candidates: [],
    }));
    const client = {
      config: vi.fn(async () => overview),
      documents: vi.fn(async () => []),
      eligibility,
      retrievalDebug,
    } as unknown as ApiClient;

    const { rerender } = render(<LiveDebug client={client} kbId="kb1" kbName="制度库一" businessTimeZone="Asia/Shanghai" />);
    rerender(<LiveDebug client={client} kbId="kb2" kbName="制度库二" businessTimeZone="Asia/Shanghai" />);
    resolveKb1([{ documentId: "d1", title: "旧库冲突文档", outcome: "CONFLICT", versionId: null }]);
    expect(await screen.findByText("新库制度")).toBeTruthy();
    expect(screen.queryByText("旧库冲突文档")).toBeNull();

    fireEvent.change(screen.getByLabelText("调试问题"), { target: { value: "报销标准" } });
    fireEvent.click(screen.getByRole("button", { name: /运\s*行\s*检\s*索/ }));
    expect(await screen.findByText("无检索结果")).toBeTruthy();
    expect(screen.getByText("索引未完成 · 不回退旧版")).toBeTruthy();
  });

  it("recovers from an eligibility ApiError on retry, shows its code/requestId, and refreshes version labels together", async () => {
    const eligibility = vi.fn()
      .mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Access denied", "req-99"))
      .mockResolvedValueOnce([{ documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "ver-v2" }]);
    const documents = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(docsFixture);
    const client = {
      config: vi.fn(async () => overview),
      documents,
      eligibility,
      retrievalDebug: vi.fn(),
    } as unknown as ApiClient;

    render(<LiveDebug client={client} kbId="kb1" kbName="制度库" businessTimeZone="Asia/Shanghai" />);
    expect(await screen.findByText(/FORBIDDEN/)).toBeTruthy();
    expect(screen.getByText(/req-99/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重新检测效力" }));
    await waitFor(() => expect(screen.getByText("可检索 1")).toBeTruthy());
    expect(screen.queryByText("v2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开效力明细" }));
    expect(screen.getByText("v2")).toBeTruthy();
  });

  it("resets eligibility expansion cleanly when switching from a conflicted KB to an all-eligible KB and attaches the responsive picker popup class", async () => {
    const eligibility = vi.fn(async (kbId: string): Promise<EligibilityItem[]> =>
      kbId === "kb1"
        ? [{ documentId: "d-conflict", title: "冲突制度", outcome: "CONFLICT", versionId: null }]
        : [{ documentId: "d-ok", title: "合规指引", outcome: "ELIGIBLE", versionId: "ver-v1" }]);
    const client = {
      config: vi.fn(async () => overview),
      documents: vi.fn(async () => docsFixture),
      eligibility,
      retrievalDebug: vi.fn(),
    } as unknown as ApiClient;

    const { rerender } = render(<LiveDebug client={client} kbId="kb1" kbName="制度库一" businessTimeZone="Asia/Shanghai" />);
    expect(await screen.findByText("冲突制度")).toBeTruthy();
    expect(screen.getByRole("button", { name: "收起效力明细" })).toBeTruthy();

    rerender(<LiveDebug client={client} kbId="kb2" kbName="制度库二" businessTimeZone="Asia/Shanghai" />);
    expect(await screen.findByText("可检索 1")).toBeTruthy();
    expect(screen.queryByText("冲突制度")).toBeNull();
    // 新库无阻断项时不应被上一个库的冲突态污染成默认展开
    expect(screen.getByRole("button", { name: "展开效力明细" })).toBeTruthy();
    expect(screen.queryByText("合规指引")).toBeNull();

    // 打开查询时点选择器应挂载响应式弹窗类名，避免窄屏裁剪
    fireEvent.mouseDown(screen.getByLabelText("查询时点"));
    fireEvent.click(screen.getByLabelText("查询时点"));
    await waitFor(() => expect(document.querySelector(".debug-time-popup")).toBeTruthy());
  });
});
