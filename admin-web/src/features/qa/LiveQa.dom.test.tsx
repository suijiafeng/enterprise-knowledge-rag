// @vitest-environment happy-dom
import { message } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient, type Conversation, type HistoryMessage } from "../../api/client";
import { loadPending, savePending } from "../../api/chatRecovery";
import { LiveQa } from "./LiveQa";

function clientWith(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    conversations: vi.fn(async () => []),
    messages: vi.fn(async () => []),
    // 在途请求：始终不结束
    raw: vi.fn(() => new Promise<Response>(() => {})),
    ...overrides,
  } as unknown as ApiClient;
}
afterEach(() => {
  cleanup();
  message.destroy();
  sessionStorage.clear();
});

const conversation: Conversation = { id: "conv", kbId: "kb", title: "虚构会话", updatedAt: "2030-01-01T00:00:00Z" };
const answered: HistoryMessage = {
  id: "m1", question: "虚构问题", answer: "中性回答", hidden: false, reason: null, stale: false, citations: [],
  createdAt: "2030-01-01T00:00:00Z", feedback: null, status: "complete", errorCode: null,
};
const named = (text: string) => ({ name: new RegExp(`^${text.split("").join("\\s*")}$`) });

it("仅激活有可见来源的编号，不显示已撤回回答的片段", async () => {
  const source = { documentId: "d", versionId: "v", title: "示例文档", excerpt: "示例片段" };
  const history = [
    { ...answered, id: "hidden", hidden: true, question: "已撤回问题", citations: [source] },
    { ...answered, answer: "示例[1]与[4]", citations: [
      { ...source, index: 1, cited: false }, { ...source, index: 4, cited: true },
    ] },
  ];
  const client = clientWith({ conversations: async () => [conversation], messages: async () => history });
  render(<LiveQa client={client} kbId="kb" modelEnabled />);
  fireEvent.click(await screen.findByText("虚构会话"));
  await screen.findByText("示例片段");
  expect(screen.queryByRole("button", { name: "来源 1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "来源 4" }));
  expect(document.activeElement?.getAttribute("data-qa-citation")).toBe("4");
  fireEvent.click(screen.getByText("已撤回问题"));
  expect(screen.queryByText("示例片段")).toBeNull();
});

describe("question composer", () => {
  it("继续提问时不沿用上条来源，也不提前断言没有引用", async () => {
    const client = clientWith({ conversations: async () => [conversation], messages: async () => [answered] });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");
    const input = screen.getByLabelText("问题输入");
    fireEvent.change(input, { target: { value: "后续问题" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("button", { name: "停止生成" });
    expect(screen.queryByText("此回答无引用来源")).toBeNull();
    expect(screen.getByText("正在核对引用来源")).toBeTruthy();
  });

  const completed = () => new Response([
    'event: draft\ndata: {"text":"临时显示的完整回答"}\n\n',
    'event: validated\ndata: {"validation":"metadata-only","citations":[]}\n\n',
    'event: done\ndata: {"status":"complete","conversationId":"conv"}\n\n',
  ].join(""), { headers: { "Content-Type": "text/event-stream" } });

  it("问答完成后历史回读失败仍可核对回答，重试只读取历史", async () => {
    const messages = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue([answered]);
    const client = clientWith({ messages, raw: vi.fn(async () => completed()) });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    const input = screen.getByLabelText("问题输入");
    fireEvent.change(input, { target: { value: "虚构问题" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const retry = await screen.findByRole("button", { name: "重新读取记录" });
    expect(screen.getByText("临时显示的完整回答")).toBeTruthy();
    expect(screen.getByText("虚构问题")).toBeTruthy();
    fireEvent.click(retry);
    await screen.findByText("中性回答");
    expect(screen.queryByText("临时显示的完整回答")).toBeNull();
    expect(screen.getAllByText("虚构问题")).toHaveLength(1);
    expect(client.raw).toHaveBeenCalledTimes(1);
    expect(messages).toHaveBeenCalledTimes(2);
  });

  it("回读失败时可核对历史和本次的同号引用，也可继续向前翻页", async () => {
    const source = { documentId: "d1", versionId: "v1", title: "前次资料", excerpt: "前次摘录" };
    const old = { ...answered, answer: "前次回答[1]", citations: [source] };
    const messagePage = vi.fn()
      .mockResolvedValueOnce({ items: [old], nextCursor: "before-1" })
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce({ items: [{ ...answered, id: "m0", answer: "更早回答" }], nextCursor: null });
    const raw = vi.fn(async () => new Response([
      'event: draft\ndata: {"text":"本次回答[1]"}\n\n',
      'event: validated\ndata: {"validation":"metadata-only","citations":[{"documentId":"d2","versionId":"v2","title":"本次资料","excerpt":"本次摘录"}]}\n\n',
      'event: done\ndata: {"status":"complete","conversationId":"conv"}\n\n',
    ].join(""), { headers: { "Content-Type": "text/event-stream" } }));
    const client = clientWith({ conversations: async () => [conversation], messagePage, raw });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("前次摘录");
    const input = screen.getByLabelText("问题输入");
    fireEvent.change(input, { target: { value: "后续问题" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("button", { name: "重新读取记录" });
    expect(screen.getByText("本次摘录")).toBeTruthy();
    const markers = screen.getAllByRole("button", { name: "来源 1" });
    expect(markers).toHaveLength(2);
    fireEvent.click(markers[0]!);
    expect(document.activeElement?.textContent).toContain("前次摘录");
    fireEvent.click(markers[1]!);
    expect(document.activeElement?.textContent).toContain("本次摘录");
    fireEvent.click(screen.getByRole("button", { name: "更早的问答" }));
    await screen.findByText("更早回答");
    expect(screen.getByText("本次摘录")).toBeTruthy();
    expect(raw).toHaveBeenCalledTimes(1);
  });

  it("历史读取被拒绝时丢弃已完成的本地回答", async () => {
    const messages = vi.fn().mockRejectedValue(new ApiError(403, "FORBIDDEN", "无权访问"));
    const client = clientWith({ messages, raw: vi.fn(async () => completed()) });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    const input = screen.getByLabelText("问题输入");
    fireEvent.change(input, { target: { value: "虚构问题" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(messages).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("临时显示的完整回答")).toBeNull();
  });

  it("does not send while an input method is composing, and sends on a plain Enter", async () => {
    const client = clientWith();
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    const input = screen.getByLabelText("问题输入") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "虚构问题" } });

    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(client.raw).not.toHaveBeenCalled();
    expect(input.value).toBe("虚构问题");

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(client.raw).toHaveBeenCalledTimes(1));
  });

  it("keeps the stop control in the composer while an answer is generating", async () => {
    render(<LiveQa client={clientWith()} kbId="kb" modelEnabled />);
    fireEvent.change(screen.getByLabelText("问题输入"), { target: { value: "虚构问题" } });
    fireEvent.keyDown(screen.getByLabelText("问题输入"), { key: "Enter" });

    const stop = await screen.findByRole("button", { name: "停止生成" });
    expect(stop.closest(".composer")).not.toBeNull();
    fireEvent.click(stop);
    expect(await screen.findByText("已停止生成，未完成的回答已丢弃")).toBeTruthy();
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("preserves reading position during a stream and resumes following at the bottom or on a new question", async () => {
    let push!: (text: string) => void;
    let seq = 0;
    const raw = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(new TextEncoder().encode(`event: draft\ndata: ${JSON.stringify({ text, seq: ++seq })}\n\n`));
      },
    }), { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    render(<LiveQa client={clientWith({ raw })} kbId="kb" modelEnabled />);
    const thread = document.querySelector<HTMLElement>(".qa-thread")!;
    Object.defineProperty(thread, "scrollHeight", { value: 1000 });
    Object.defineProperty(thread, "clientHeight", { value: 200 });
    const scroll = vi.spyOn(thread, "scrollTo");
    fireEvent.change(screen.getByLabelText("问题输入"), { target: { value: "虚构问题" } });
    fireEvent.keyDown(screen.getByLabelText("问题输入"), { key: "Enter" });
    await waitFor(() => expect(raw).toHaveBeenCalledTimes(1));
    act(() => push("第一段"));
    await screen.findByText(/第一段/);

    thread.scrollTop = 100;
    fireEvent.scroll(thread);
    scroll.mockClear();
    act(() => push("第二段"));
    await screen.findByText(/第二段/);
    expect(scroll).not.toHaveBeenCalled();

    thread.scrollTop = 790;
    fireEvent.scroll(thread);
    act(() => push("第三段"));
    await screen.findByText(/第三段/);
    expect(scroll).toHaveBeenCalled();

    thread.scrollTop = 100;
    fireEvent.scroll(thread);
    fireEvent.click(screen.getByRole("button", { name: "停止生成" }));
    await screen.findByText("已停止生成，未完成的回答已丢弃");
    scroll.mockClear();
    fireEvent.change(screen.getByLabelText("问题输入"), { target: { value: "新的虚构问题" } });
    fireEvent.keyDown(screen.getByLabelText("问题输入"), { key: "Enter" });
    await waitFor(() => expect(raw).toHaveBeenCalledTimes(2));
    act(() => push("新回答"));
    await screen.findByText(/新回答/);
    expect(scroll).toHaveBeenCalled();
  });
});

describe("answer feedback", () => {
  it("keeps the down-vote form and its input when submitting fails", async () => {
    const client = clientWith({
      conversations: vi.fn(async () => [conversation]),
      messages: vi.fn(async () => [answered]),
      rate: vi.fn(async () => { throw new Error("network"); }),
    });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    fireEvent.click(await screen.findByRole("button", { name: /踩/ }));
    fireEvent.change(await screen.findByLabelText("补充说明"), { target: { value: "中性说明" } });
    fireEvent.mouseDown(screen.getByLabelText("点踩原因"));
    fireEvent.click((await screen.findAllByText(/./, { selector: ".ant-select-item-option-content" }))[0]!);
    fireEvent.click(screen.getByRole("button", named("提交")));

    expect(await screen.findByText("反馈提交失败")).toBeTruthy();
    expect(client.rate).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("补充说明") as HTMLInputElement).value).toBe("中性说明");
    // 加载图标离场动画期间仍计入按钮名称
    await waitFor(() => expect((screen.getByRole("button", { name: /提\s*交$/ }) as HTMLButtonElement).disabled).toBe(false));
  });
});

describe("conversation switching", () => {
  const second: Conversation = { ...conversation, id: "conv2", title: "另一个会话" };
  const later: HistoryMessage = { ...answered, id: "m2", question: "另一个问题", answer: "另一个回答" };

  it("clears the previous conversation at once and blocks sending until the new one loads", async () => {
    let resolve!: (m: HistoryMessage[]) => void;
    const messages = vi.fn(async (id: string) => id === "conv" ? [answered] : new Promise<HistoryMessage[]>((r) => { resolve = r; }));
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation, second]), messages })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");

    fireEvent.click(screen.getByText("另一个会话"));
    expect(screen.queryByText("中性回答")).toBeNull();
    expect(screen.queryByText("暂无问答记录")).toBeNull();
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(true);

    resolve([later]);
    expect(await screen.findByText("另一个回答")).toBeTruthy();
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("does not show the previous conversation when loading the next one fails", async () => {
    const messages = vi.fn(async (id: string) => { if (id === "conv") return [answered]; throw new Error("network"); });
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation, second]), messages })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");
    fireEvent.click(screen.getByText("另一个会话"));
    expect(await screen.findByText("无法读取该会话")).toBeTruthy();
    expect(screen.queryByText("中性回答")).toBeNull();
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("does not stay in the loading state when the knowledge base changes mid-load", async () => {
    const messages = vi.fn(() => new Promise<HistoryMessage[]>(() => {}));
    const client = clientWith({ conversations: vi.fn(async () => [conversation]), messages });
    const { rerender } = render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(true);
    rerender(<LiveQa client={client} kbId="kb2" modelEnabled />);
    await waitFor(() => expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).disabled).toBe(false));
  });

  it("ignores a late history response after starting a new conversation", async () => {
    let resolve!: (m: HistoryMessage[]) => void;
    const messages = vi.fn(() => new Promise<HistoryMessage[]>((r) => { resolve = r; }));
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation]), messages })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    fireEvent.click(screen.getByRole("button", { name: /新会话/ }));
    resolve([answered]);
    expect(await screen.findByText("暂无问答记录")).toBeTruthy();
    expect(screen.queryByText("中性回答")).toBeNull();
  });
});

describe("request recovery", () => {
  it("恢复一条提问时保留其他知识库的请求", async () => {
    for (const kbId of ["kb", "other"]) savePending({ requestId: "test-" + kbId, kbId, question: "示例" });
    const client = clientWith({
      chatRequest: async () => ({ status: "complete", conversationId: "conv", acceptedAt: answered.createdAt }),
      messages: async () => [answered],
    });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    await screen.findByText("中性回答");
    expect(loadPending("kb")).toBeNull();
    expect(loadPending("other")?.requestId).toBe("test-other");
  });

  it("切换知识库后隐藏旧列表和未发送内容", async () => {
    const client = clientWith({ conversations: async () => [conversation] });
    const { rerender } = render(<LiveQa client={client} kbId="kb" modelEnabled />);
    await screen.findByText("虚构会话");
    fireEvent.change(screen.getByLabelText("问题输入"), { target: { value: "未发送" } });
    rerender(<LiveQa client={client} kbId="kb2" modelEnabled />);
    expect(screen.queryByText("虚构会话")).toBeNull();
    expect((screen.getByLabelText("问题输入") as HTMLTextAreaElement).value).toBe("");
    await act(async () => {});
  });
  it("用户已选其他会话时，迟到的恢复结果不会切回原会话", async () => {
    savePending({ requestId: "11111111-1111-4111-8111-111111111111", kbId: "kb", question: "示例问题" });
    let finish!: () => void;
    const chatRequest = async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { status: "complete", conversationId: "previous", acceptedAt: "2030-01-01T00:00:00Z" };
    };
    const messages = vi.fn(async () => [answered]);
    const client = clientWith({ chatRequest, messages, conversations: async () => [conversation] });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");
    await act(async () => finish());
    expect(messages).toHaveBeenCalledTimes(1);
    expect(messages).not.toHaveBeenCalledWith("previous");
  });

  it("切换会话后旧反馈不刷新当前记录，草稿和分页游标不串用", async () => {
    let finish!: () => void;
    const rate = vi.fn(async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { rating: "up" as const, reason: null, comment: null, version: 1, status: "open" as const, updatedAt: answered.createdAt };
    });
    const messagePage = vi.fn(async () => ({ items: [answered], nextCursor: "cursor-a" }));
    const client = clientWith({ rate, messagePage, conversations: async () => [conversation] });
    render(<LiveQa client={client} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");
    const input = screen.getByLabelText("问题输入") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "未发送的问题" } });
    fireEvent.click(screen.getByRole("button", { name: "赞" }));
    fireEvent.click(screen.getByRole("button", { name: /新会话/ }));
    await act(async () => finish());
    expect(messagePage).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("中性回答")).toBeNull();
    expect(input.value).toBe("");
    fireEvent.click(screen.getByText("虚构会话"));
    await screen.findByText("中性回答");
    expect(input.value).toBe("未发送的问题");
  });

  it("reloads the saved answer by request id and does not post again", async () => {
    savePending({ requestId: "11111111-1111-4111-8111-111111111111", kbId: "kb", question: "虚构问题" });
    const raw = vi.fn(() => { throw new Error("must not resend"); });
    const chatRequest = vi.fn(async () => ({
      status: "complete", conversationId: "conv", messageId: "m1", acceptedAt: "2030-01-01T00:00:00Z",
      question: "虚构问题", answer: "中性回答",
    }));
    render(<LiveQa client={clientWith({
      raw, chatRequest,
      conversations: vi.fn(async () => [conversation]),
      messages: vi.fn(async () => [answered]),
    })} kbId="kb" modelEnabled />);
    expect(await screen.findByText("已按原请求编号恢复，没有重新发送。")).toBeTruthy();
    expect(await screen.findByText("中性回答")).toBeTruthy();
    expect(raw).not.toHaveBeenCalled();
    expect(chatRequest).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111");
  });

  it("pages history with a cursor and keeps both pages", async () => {
    const earlier: HistoryMessage = { ...answered, id: "m0", question: "更早的问题", answer: "更早的回答" };
    const messagePage = vi.fn(async (_id: string, query?: { before?: string }) => query?.before
      ? { items: [earlier], nextCursor: null }
      : { items: [answered], nextCursor: "cursor-1" });
    render(<LiveQa client={clientWith({
      conversations: vi.fn(async () => [conversation]),
      messagePage,
    })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    await screen.findByText("中性回答");
    const thread = document.querySelector<HTMLElement>(".qa-thread")!;
    Object.defineProperty(thread, "scrollHeight", { value: 5000 });
    const scroll = vi.spyOn(thread, "scrollTo");
    fireEvent.click(screen.getByRole("button", { name: "更早的问答" }));
    expect(await screen.findByText("更早的回答")).toBeTruthy();
    expect(screen.getByText("中性回答")).toBeTruthy();
    expect(messagePage).toHaveBeenLastCalledWith("conv", { limit: 2, before: "cursor-1" });
    expect(scroll).toHaveBeenLastCalledWith({ top: 0 });
  });
});

describe("refusals and cited sources", () => {
  it("shows a no-evidence refusal as a normal answer, without an error style or retry", async () => {
    const refused: HistoryMessage = { ...answered, id: "m3", answer: null, status: "refused", errorCode: "NO_EVIDENCE" };
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation]), messages: vi.fn(async () => [refused]) })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    expect(await screen.findByText(/资料中没有足够依据回答这个问题/)).toBeTruthy();
    expect(document.querySelector(".ant-alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /重试/ })).toBeNull();
  });

  it("uses the server's refusal text in history so it matches the live answer", async () => {
    const live = "资料中没有足够依据回答这个问题。可以换个说法再问，或联系人事服务台。";
    const refused: HistoryMessage = { ...answered, id: "m5", answer: null, status: "refused", errorCode: "NO_EVIDENCE", reason: live };
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation]), messages: vi.fn(async () => [refused]) })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    expect(await screen.findByText(live)).toBeTruthy();
  });

  it("keeps the composer outside the scrolling thread so it stays at the bottom", async () => {
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => []) })} kbId="kb" modelEnabled />);
    const input = await screen.findByLabelText("问题输入");
    const thread = document.querySelector(".qa-thread");
    expect(thread).toBeTruthy();
    expect(thread?.contains(input)).toBe(false);
    expect(input.closest(".composer")?.parentElement?.classList.contains("ant-card-body")).toBe(true);
  });

  it("lists only the sources the answer cited, keeping their numbers, and shows the support check", async () => {
    const withSources: HistoryMessage = {
      ...answered, id: "m4", answer: "依据第二条[2]。",
      citations: [
        { documentId: "d1", versionId: "v1", title: "未引用的资料", excerpt: "甲", index: 1, cited: false },
        { documentId: "d2", versionId: "v2", title: "被引用的资料", excerpt: "乙", index: 2, cited: true },
      ],
      support: { checked: 1, supported: 1, weak: [] },
    };
    render(<LiveQa client={clientWith({ conversations: vi.fn(async () => [conversation]), messages: vi.fn(async () => [withSources]) })} kbId="kb" modelEnabled />);
    fireEvent.click(await screen.findByText("虚构会话"));
    fireEvent.click(await screen.findByText(/依据第二条/));
    expect(await screen.findByText("被引用的资料")).toBeTruthy();
    expect(screen.queryByText("未引用的资料")).toBeNull();
    expect(document.querySelector('[data-qa-citation="2"] .chunk-seq')?.textContent).toBe("[2]");
    expect(screen.getByText(/原文匹配 1\/1 句/)).toBeTruthy();
  });
});

it("跳到被点击的回答的来源，而不是当前选中的同号引用", async () => {
  const first = {
    ...answered,
    answer: "较早回答[1]",
    citations: [{ documentId: "doc-1", versionId: "v1", title: "旧回答来源", excerpt: "虚构摘录甲" }],
  };
  const second = {
    ...answered,
    id: "m2",
    answer: "较新回答[1]",
    citations: [{ documentId: "doc-2", versionId: "v2", title: "新回答来源", excerpt: "虚构摘录乙" }],
  };
  render(<LiveQa client={clientWith({
    conversations: vi.fn(async () => [conversation]),
    messages: vi.fn(async () => [first, second]),
  })} kbId="kb" modelEnabled />);
  fireEvent.click(await screen.findByText("虚构会话"));
  await screen.findByText("新回答来源");
  fireEvent.click(screen.getAllByRole("button", { name: "来源 1" })[0]!);
  const citation = document.querySelector("[data-qa-citation='1']");
  expect(citation?.textContent).toContain("旧回答来源");
  expect(document.activeElement).toBe(citation);
  expect(citation?.textContent).toContain("[1]");
  fireEvent.click(screen.getByRole("button", { name: "返回回答" }));
  expect(document.activeElement).toBe(screen.getAllByRole("button", { name: "来源 1" })[0]);
});
