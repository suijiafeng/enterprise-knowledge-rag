// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ZhikuWidget } from "./ZhikuWidget.js";

/** 一个永不结束的 SSE 响应：请求处于在途状态，直到被中止。 */
function pendingStream(signal: AbortSignal | null | undefined) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("event: draft\ndata: {\"text\":\"年假\",\"seq\":1}\n\n"));
      signal?.addEventListener("abort", () => controller.error(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("widget keyboard focus", () => {
  function viewport(mobile: boolean) {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    } as unknown as MediaQueryList);
  }

  it("focuses the question on open and returns to the launcher after Escape or close", () => {
    viewport(false);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" />);
    const launcher = screen.getByRole("button", { name: "打开知库问答" });
    launcher.focus();
    fireEvent.click(launcher);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "问题" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "打开知库问答" }));
    fireEvent.click(document.activeElement!);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "打开知库问答" }));
  });

  it("keeps Tab navigation inside the mobile full-screen panel", () => {
    viewport(true);
    render(<><button>宿主操作</button><ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen /></>);
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    const close = screen.getByRole("button", { name: "关闭" });
    const question = screen.getByRole("textbox", { name: "问题" });
    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(question);
    fireEvent.change(question, { target: { value: "虚构问题" } });
    const send = screen.getByRole("button", { name: "发送" });
    send.focus();
    fireEvent.keyDown(send, { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it("leaves desktop host keyboard navigation available", () => {
    viewport(false);
    render(<><button>宿主操作</button><ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen /></>);
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBeNull();
    const question = screen.getByRole("textbox", { name: "问题" });
    question.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    fireEvent(question, tab);
    expect(tab.defaultPrevented).toBe(false);
    const host = screen.getByRole("button", { name: "宿主操作" });
    host.focus();
    fireEvent.keyDown(host, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });
});

describe("widget composer", () => {
  it("keeps stop in the composer and discards the draft when it is pressed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => pendingStream(init.signal)));
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    fireEvent.change(screen.getByRole("textbox", { name: "问题" }), { target: { value: "虚构长问题" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await screen.findByText("年假");
    const stop = screen.getByRole("button", { name: "停止生成" });
    expect(stop.closest("form")?.className).toBe("zhiku-form");
    expect(screen.queryByRole("button", { name: "发送" })).toBeNull();
    fireEvent.click(stop);
    await screen.findByText("已停止，未完成的回答已丢弃。");
    expect(screen.queryByText("年假")).toBeNull();
    expect(screen.getByRole("button", { name: "发送" })).toBeTruthy();
  });

  it("clears the introductory copy once a conversation starts", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => pendingStream(init.signal)));
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen greeting="查询制度与流程" />);
    expect(screen.getByText("查询制度与流程")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "虚构问题" } });
    fireEvent.click(screen.getByText("发送"));
    await screen.findByText("年假");
    expect(screen.queryByText("查询制度与流程")).toBeNull();
  });

  it("does not send while an input method is composing, and sends on a plain Enter", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => pendingStream(init.signal));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    const input = screen.getByLabelText("问题") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "虚构问题" } });

    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(input.value).toBe("虚构问题");

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });
});

describe("widget answer provenance", () => {
  it("explains that recovered answers cannot expand their sources", async () => {
    sessionStorage.setItem("zhiku.widget.pending", JSON.stringify({ requestId: "fictional-r1", kbId: "kb-a", question: "虚构问题" }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: "complete", answer: "已保存的虚构回答。[1]", messageId: "fictional-m1" }), {
      status: 200, headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    await screen.findByText("已保存的虚构回答。[1]");
    expect(screen.getByText("已恢复回答，来源暂不可展开")).toBeTruthy();
    expect(screen.queryByText("来源信息检查通过，请核对内容")).toBeNull();
    expect(screen.queryByRole("button", { name: "来源 1" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/chat/requests/fictional-r1", expect.objectContaining({ method: "GET" }));
  });

  it("keeps the metadata-only notice for a newly completed answer", async () => {
    const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const answer = sse("draft", { text: "新生成的虚构回答", seq: 1 }) + sse("validated", { citations: [], validation: "metadata-only" }) + sse("done", { status: "complete" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(answer, { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    fireEvent.change(screen.getByRole("textbox", { name: "问题" }), { target: { value: "虚构问题" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await screen.findByText("来源信息检查通过，请核对内容");
    expect(screen.queryByText("已恢复回答，来源暂不可展开")).toBeNull();
  });
});

describe("widget feedback", () => {
  it("keeps the reason choices open when a down-vote fails, so it can be resent", async () => {
    const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const answer = [sse("draft", { text: "中性回答", seq: 1 }), sse("validated", { citations: [], validation: "metadata-only" }),
      sse("done", { status: "complete", messageId: "m1" })].join("");
    const fetchMock = vi.fn(async (url: string) => url.endsWith("/feedback")
      ? new Response(null, { status: 503 })
      : new Response(answer, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "虚构问题" } });
    fireEvent.click(screen.getByText("发送"));
    fireEvent.click(await screen.findByText("踩"));
    fireEvent.click(screen.getByText("答错了"));

    const toast = await screen.findByText("反馈提交失败，请稍后再试");
    expect(toast.className).toContain("zhiku-toast");
    fireEvent.click(screen.getByText("答错了"));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("/feedback"))).toHaveLength(2));
  });
});

describe("widget scrolling", () => {
  it("follows new text only while the reader is near the bottom", async () => {
    let push!: (text: string) => void;
    let seq = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(new TextEncoder().encode(`event: draft\ndata: ${JSON.stringify({ text, seq: ++seq })}\n\n`));
      },
    }), { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    const { container } = render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    const body = container.querySelector(".zhiku-body") as HTMLDivElement;
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(body, "clientHeight", { configurable: true, value: 200 });
    const scrollTo = vi.fn();
    body.scrollTo = scrollTo as unknown as typeof body.scrollTo;

    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "虚构问题" } });
    fireEvent.click(screen.getByText("发送"));
    await waitFor(() => expect(push).toBeTypeOf("function"));
    act(() => push("第一段"));
    await screen.findByText(/第一段/);

    body.scrollTop = 100;
    fireEvent.scroll(body);
    scrollTo.mockClear();
    act(() => push("第二段"));
    await screen.findByText(/第二段/);
    expect(scrollTo).not.toHaveBeenCalled();

    body.scrollTop = 790;
    fireEvent.scroll(body);
    act(() => push("第三段"));
    await screen.findByText(/第三段/);
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
  });
});

describe("widget context switch", () => {
  it("polls a running receipt with GET until complete and then stops", async () => {
    vi.useFakeTimers();
    sessionStorage.setItem("zhiku.widget.pending", JSON.stringify({ requestId: "running", kbId: "kb-a", question: "先前的问题" }));
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ status: "running" }))
      .mockResolvedValueOnce(Response.json({ status: "complete", answer: "恢复完成", conversationId: "recovered" }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(screen.getByText("恢复完成")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe("/api/chat/requests/running");
      expect(init.method).toBe("GET");
    }
    expect(sessionStorage.getItem("zhiku.widget.pending")).toBeNull();
  });

  it("keeps new questions available and lets a failed lookup retry without another POST", async () => {
    sessionStorage.setItem("zhiku.widget.pending", JSON.stringify({ requestId: "r1", kbId: "kb-a", question: "先前的问题" }));
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ status: "complete", answer: "上次的回答" }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen greeting="开始提问" />);
    const retry = await screen.findByRole("button", { name: "重新查询上次回答" });
    expect(screen.queryByText("开始提问")).toBeNull();
    expect(screen.getByLabelText("问题").hasAttribute("disabled")).toBe(false);
    fireEvent.click(retry);
    await screen.findByText("上次的回答");
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET"]);
  });

  it("cancels scheduled recovery on unmount", async () => {
    vi.useFakeTimers();
    sessionStorage.setItem("zhiku.widget.pending", JSON.stringify({ requestId: "running", kbId: "kb-a", question: "先前的问题" }));
    const fetchMock = vi.fn(async () => Response.json({ status: "running" }));
    vi.stubGlobal("fetch", fetchMock);
    const { unmount } = render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(screen.getByText(/上次回答仍在生成/)).toBeTruthy();
    unmount();
    await vi.advanceTimersByTimeAsync(200000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ignores a delayed recovery when the user already asked a new question in the same knowledge base", async () => {
    const storageKey = "zhiku.widget.pending";
    sessionStorage.setItem(storageKey, JSON.stringify({ requestId: "old", kbId: "kb-a", question: "先前的问题" }));
    let restore!: (value: Response) => void;
    const delayed = new Promise<Response>(resolve => { restore = resolve; });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => init.method === "GET" ? delayed : pendingStream(init.signal));
    vi.stubGlobal("fetch", fetchMock);
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "新的提问" } });
    fireEvent.click(screen.getByText("发送"));
    await screen.findByText("年假");
    const current = sessionStorage.getItem(storageKey);
    expect(current).toContain("新的提问");
    await act(async () => {
      restore(Response.json({ status: "complete", answer: "先前的回答", conversationId: "old-conversation" }));
    });
    expect(screen.queryByText("先前的回答")).toBeNull();
    expect(screen.getByText("新的提问")).toBeTruthy();
    expect(screen.getByText("年假")).toBeTruthy();
    expect(sessionStorage.getItem(storageKey)).toBe(current);
    fireEvent.click(screen.getByRole("button", { name: "停止生成" }));
    await screen.findByText("已停止，未完成的回答已丢弃。");
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "继续提问" } });
    fireEvent.click(screen.getByText("发送"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1].body)).conversationId).toBeUndefined();
  });

  it("drops the conversation and aborts the in-flight request when the host switches knowledge base", async () => {
    const calls: { kbId: string; conversationId?: string; signal: AbortSignal | null | undefined }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { kbId: string; conversationId?: string };
      calls.push({ kbId: body.kbId, ...(body.conversationId ? { conversationId: body.conversationId } : {}), signal: init.signal });
      return pendingStream(init.signal);
    }));
    const { rerender } = render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);

    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "年假有几天" } });
    fireEvent.click(screen.getByText("发送"));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.kbId).toBe("kb-a");
    await screen.findByText("年假");
    expect(screen.getByText("年假有几天")).toBeTruthy();

    await act(async () => {
      rerender(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-b" defaultOpen />);
    });
    expect(calls[0]?.signal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByText("年假有几天")).toBeNull());
    expect(screen.queryByText("已停止，未完成的回答已丢弃。")).toBeNull();
    expect((screen.getByLabelText("问题") as HTMLTextAreaElement).disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "报销流程" } });
    fireEvent.click(screen.getByText("发送"));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.kbId).toBe("kb-b");
    expect(calls[1]?.conversationId).toBeUndefined();
    expect(screen.getByText("报销流程")).toBeTruthy();
  });
});

describe("widget refusal", () => {
  it("shows a no-evidence refusal as a plain answer, not an alert", async () => {
    const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const body = sse("error", { code: "NO_EVIDENCE", message: "资料中没有足够依据回答这个问题。", requestId: "r", retryable: false, discardDraft: true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "食堂几点开门" } });
    fireEvent.click(screen.getByText("发送"));
    expect(await screen.findByText("资料中没有足够依据回答这个问题。")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("confirms a vote with a short toast that goes away, and Esc closes the panel", async () => {
    const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const answer = [sse("draft", { text: "中性回答", seq: 1 }), sse("validated", { citations: [], validation: "metadata-only" }),
      sse("done", { status: "complete", messageId: "m2" })].join("");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/feedback")
      ? new Response(null, { status: 204 })
      : new Response(answer, { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    render(<ZhikuWidget endpoint="/api/chat" knowledgeBaseId="kb-a" defaultOpen />);
    fireEvent.change(screen.getByLabelText("问题"), { target: { value: "虚构问题" } });
    fireEvent.click(screen.getByText("发送"));
    fireEvent.click(await screen.findByText("赞"));
    expect(await screen.findByText("已收到反馈，谢谢")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("已收到反馈，谢谢")).toBeNull(), { timeout: 4000 });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("打开知库问答")).toBeTruthy();
  });
});
