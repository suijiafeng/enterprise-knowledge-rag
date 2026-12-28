import { Alert, Button, Card, Input, Tag, Typography } from "antd";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useNotice } from "../../notice";
import { type ApiClient, type Conversation, type HistoryMessage } from "../../api/client";
import { clearPending, loadPending, recoveryAction } from "../../api/chatRecovery";
import { streamAnswer } from "../../api/chatStream";
import { AnswerText } from "./AnswerText";
import { useCitationJump } from "./useCitationJump";
import { FeedbackBar } from "./FeedbackBar";
import { OutcomeNote } from "./outcome";
import { EmptyState, ErrorState, LoadingList } from "../../components/StateViews";
import { chatReducer, citedSources, createRequestGate, initialChatState, visibleCitations, type Citation } from "./chatState";
import { NoEvidenceAnswer, SupportTag } from "./NoEvidenceAnswer";
import "./workbench.css";

const VALIDATED_NOTE = "来源信息检查通过，请核对内容";
const HISTORY_PAGE = 2;

function Sources({ citations, active, returnToAnswer }: {
  citations: Citation[];
  active: number | undefined;
  returnToAnswer: (index: number) => (() => void) | undefined;
}) {
  if (citations.length === 0) return <Typography.Text type="secondary">选择回答查看来源</Typography.Text>;
  const cited = citedSources(citations);
  if (cited.length === 0) return <Typography.Text type="secondary">此回答无引用来源</Typography.Text>;
  return (
    <>
      {cited.map((c) => {
        const back = returnToAnswer(c.index);
        return (
          <div key={`${c.versionId}-${c.index}`} data-qa-citation={c.index} tabIndex={-1} className={active === c.index ? "source-card active" : "source-card"}>
            <div className="source-head">
              <span className="chunk-seq">[{c.index}]</span>
              <span className="source-title" title={c.title}>{c.title}</span>
              {back && <Button type="link" size="small" onClick={back}>返回回答</Button>}
            </div>
            <div className="chunk-text">{c.excerpt}</div>
          </div>
        );
      })}
    </>
  );
}

/** 基于 POST /api/chat 的真实问答。除非流到达 validated + done，否则丢弃未完成的草稿。 */
export function LiveQa({ client, kbId, modelEnabled }: { client: ApiClient; kbId: string; modelEnabled: boolean }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [history, setHistory] = useState<HistoryMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [question, setQuestion] = useState("");
  const { panel: sourcesPanel, jumpToCitation, returnToAnswer } = useCitationJump();
  const [active, setActive] = useState<number>();
  const notice = useNotice();
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const showEarlier = useRef(false);
  const followBottom = useRef(true);
  const [stream, dispatch] = useReducer(chatReducer, initialChatState);
  const abort = useRef<AbortController>(undefined);
  const gate = useRef(createRequestGate());

  /** 放弃当前请求：中止它，忽略其迟到的事件并清空草稿。 */
  const leave = useCallback(() => {
    abort.current?.abort();
    gate.current.invalidate();
    followBottom.current = true;
    dispatch({ type: "reset" });
  }, []);

  const loads = useRef(createRequestGate());
  const loadConversations = useCallback(async () => {
    const g = loads.current.next();
    try {
      const all = await client.conversations();
      if (loads.current.isCurrent(g)) setConversations(all.filter((c) => c.kbId === kbId));
    } catch {
      if (loads.current.isCurrent(g)) notice.error("无法读取会话历史");
    }
  }, [client, kbId]);

  const loadHistory = useCallback(async (id: string | undefined, before?: string) => {
    if (!id) {
      setHistory([]);
      setOlderCursor(null);
      return;
    }
    const g = loads.current.next();
    try {
      if (client.messagePage) {
        const page = await client.messagePage(id, { limit: HISTORY_PAGE, ...(before ? { before } : {}) });
        if (!loads.current.isCurrent(g)) return;
        showEarlier.current = Boolean(before);
        setHistory((current) => before ? [...page.items, ...current] : page.items);
        setOlderCursor(page.nextCursor);
        if (!before) setSelected(page.items.at(-1)?.id);
      } else {
        const messages = await client.messages(id);
        if (!loads.current.isCurrent(g)) return;
        setHistory(messages);
        setOlderCursor(null);
        setSelected(messages.at(-1)?.id);
      }
    } catch {
      if (loads.current.isCurrent(g)) notice.error("无法读取该会话");
    } finally {
      if (loads.current.isCurrent(g)) setHistoryLoading(false);
    }
  }, [client]);

  /** 切换或新建会话：作废迟到的历史响应，并立即清空上一会话的内容。 */
  const openConversation = (id: string | undefined) => {
    leave();
    loads.current.invalidate();
    setConversationId(id);
    setHistory([]);
    setSelected(undefined);
    setHistoryLoading(id !== undefined);
    if (id) void loadHistory(id);
  };

  useEffect(() => {
    leave();
    setConversationId(undefined);
    setHistory([]);
    setOlderCursor(null);
    setHistoryLoading(false);
    void loadConversations();
  }, [loadConversations, leave]);

  useEffect(() => {
    const pending = loadPending(kbId);
    if (!pending) return undefined;
    let stopped = false;
    void (async () => {
      try {
        let outcome = await client.chatRequest(pending.requestId);
        for (let attempt = 0; attempt < 3 && !stopped && recoveryAction(outcome.status) === "wait"; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          if (stopped) return;
          outcome = await client.chatRequest(pending.requestId);
        }
        if (stopped) return;
        const action = recoveryAction(outcome.status);
        if (action !== "load" || !outcome.conversationId) {
          if (action === "wait") notice.info("上一次提问已提交，仍在生成。刷新只会查询，不会重新发送。", 5);
          else clearPending();
          return;
        }
        clearPending();
        notice.success("已按原请求编号恢复，没有重新发送。");
        setConversationId(outcome.conversationId);
        setHistoryLoading(true);
        await loadHistory(outcome.conversationId);
      } catch {
        if (!stopped) clearPending();
      }
    })();
    return () => {
      stopped = true;
    };
  }, [kbId, client, loadHistory]);

  useEffect(() => () => abort.current?.abort(), []);

  const running = stream.status === "streaming" || stream.status === "validated";
  const send = async (text: string) => {
    const q = text.trim();
    if (!q || running || historyLoading) return;
    followBottom.current = true;
    setQuestion("");
    abort.current = new AbortController();
    const generation = gate.current.next();
    const current = () => gate.current.isCurrent(generation);
    dispatch({ type: "start", question: q });
    let target = conversationId;
    await streamAnswer(client, conversationId ? { kbId, question: q, conversationId } : { kbId, question: q },
      (action) => { if (current()) dispatch(action); }, {
        signal: abort.current.signal,
        onConversation: (id) => { if (current()) { target = id; setConversationId(id); } },
      });
    if (!current()) return;
    await loadConversations();
    await loadHistory(target);
  };

  const stop = () => {
    abort.current?.abort();
    dispatch({ type: "cancel" });
  };

  // 窄屏使用外层滚动区；切换会话与结束生成后也保持回答和输入区可见。
  const thread = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const scrollPosition = useCallback(() => {
    const el = thread.current;
    if (!el) return undefined;
    const viewport = el.closest<HTMLElement>(".shell-content");
    if (viewport && window.getComputedStyle(el).overflowY === "visible" && composer.current) {
      const number = (value: string) => Number.parseFloat(value) || 0;
      const viewStyle = window.getComputedStyle(viewport);
      const inputStyle = window.getComputedStyle(composer.current);
      const bodyStyle = window.getComputedStyle(el.parentElement!);
      const space = composer.current.offsetHeight + number(inputStyle.marginTop)
        + number(bodyStyle.paddingBottom) + number(viewStyle.paddingBottom);
      const rect = el.getBoundingClientRect(), view = viewport.getBoundingClientRect();
      return { scroller: viewport,
        first: Math.max(0, viewport.scrollTop + rect.top - view.top - number(viewStyle.paddingTop)),
        latest: Math.max(0, viewport.scrollTop + rect.bottom - view.bottom + space) };
    }
    return { scroller: el, first: 0, latest: Math.max(0, el.scrollHeight - el.clientHeight) };
  }, []);

  useEffect(() => {
    const el = thread.current;
    const viewport = el?.closest<HTMLElement>(".shell-content");
    const onScroll = (event: Event) => {
      const position = scrollPosition();
      if (position && event.currentTarget === position.scroller) {
        followBottom.current = Math.abs(position.latest - position.scroller.scrollTop) < 48;
      }
    };
    el?.addEventListener("scroll", onScroll, { passive: true });
    viewport?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el?.removeEventListener("scroll", onScroll);
      viewport?.removeEventListener("scroll", onScroll);
    };
  }, [scrollPosition]);

  useEffect(() => {
    const fromStart = showEarlier.current;
    showEarlier.current = false;
    if (running && !followBottom.current && !fromStart) return;
    const position = scrollPosition();
    position?.scroller.scrollTo?.({ top: fromStart ? position.first : position.latest });
  }, [history, stream.text, stream.status, running, scrollPosition]);

  const selectedMessage = history.find((m) => m.id === selected);
  const citations = visibleCitations(running, stream.citations, selectedMessage);

  return (
    <div className="page qa-page qa-workbench">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">问答工作台</Typography.Title>
        </div>
      </div>
      {!modelEnabled && <Alert type="warning" showIcon className="scaffold-alert" title="对话模型未启用" description="请联系管理员配置模型后再提问" />}
      <div className="qa-grid">
        <Card size="small" className="qa-main">
          <div className="qa-thread" ref={thread}>
          {historyLoading && <LoadingList rows={3} />}
          {!historyLoading && history.length === 0 && stream.status === "idle" && (
            <EmptyState icon="chat" title="暂无问答记录" description="输入问题，查找有权访问的生效资料" />
          )}
          {olderCursor && conversationId && (
            <Button block className="older-history" onClick={() => void loadHistory(conversationId, olderCursor)}>更早的问答</Button>
          )}
          {history.map((m) => (
            <div key={m.id} onClick={() => setSelected(m.id)}>
              <div className="bubble-user">{m.question}</div>
              <div className={m.id === selected ? "answer-card selected" : "answer-card"}>
                {m.status === "refused" && m.errorCode === "NO_EVIDENCE" ? (
                  <NoEvidenceAnswer message={m.reason ?? undefined} />
                ) : m.status !== "complete" ? (
                  <OutcomeNote status={m.status} errorCode={m.errorCode} />
                ) : m.hidden ? (
                  <Alert type="warning" showIcon title="来源已撤回或变更，这条回答已隐藏" />
                ) : (
                  <>
                    <AnswerText text={m.answer ?? ""} citations={running ? [] : m.citations} activeIndex={m.id === selected ? active : undefined} onCite={setActive} onOpenCitation={(index, origin) => { setSelected(m.id); jumpToCitation(index, origin, m.id); }} />
                    <div className="answer-foot">
                      <span className="qa-validation">{VALIDATED_NOTE}</span>
                      {m.support && <SupportTag support={m.support} />}
                      {m.stale && <Tag color="orange">所依据版本已不是当前生效版本</Tag>}
                    </div>
                    <FeedbackBar current={m.feedback} onSubmit={async (body) => {
                      try {
                        await client.rate(m.id, body);
                      } catch (e) {
                        notice.error("反馈提交失败");
                        throw e;
                      }
                      await loadHistory(conversationId);
                    }} />
                  </>
                )}
              </div>
            </div>
          ))}
          {stream.status !== "idle" && stream.status !== "complete" && (
            <>
              <div className="bubble-user">{stream.question}</div>
              <div className="replay-card">
                {running && (
                  <>
                    <p className="answer-text">{stream.text || "正在检索与生成…"}<span className="caret" aria-hidden="true" /></p>
                  </>
                )}
                {stream.status === "cancelled" && <Alert type="info" showIcon title="已停止生成，未完成的回答已丢弃" />}
                {stream.status === "failed" && stream.error?.code === "ANSWER_SAVED" && <Alert type="info" showIcon title={stream.error.message} />}
                {stream.status === "failed" && stream.error?.code === "NO_EVIDENCE" && <NoEvidenceAnswer message={stream.error.message} />}
                {stream.status === "failed" && stream.error?.code !== "ANSWER_SAVED" && stream.error?.code !== "NO_EVIDENCE" && (
                  <ErrorState code={stream.error?.code ?? "UNKNOWN"} message={stream.error?.message ?? "生成失败"}
                    requestId={stream.error?.requestId || undefined}
                    {...(stream.error?.retryable === false ? {} : { onRetry: () => void send(stream.question) })} />
                )}
              </div>
            </>
          )}
          </div>
          <div className="composer" ref={composer}>
            <Input.TextArea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={2000}
              placeholder={modelEnabled ? "输入问题，查找知识库资料" : "对话模型未启用"} disabled={!modelEnabled || running || historyLoading}
              aria-label="问题输入"
              onKeyDown={(e) => {
                // 输入法组字时的 Enter 只用于确认候选词
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                void send(question);
              }} />
            <div className="composer-foot">
              <span className="composer-shortcuts"><kbd>Enter</kbd> 发送 <span>·</span> <kbd>Shift + Enter</kbd> 换行</span>
              {running ? <Button className="stop-btn" onClick={stop}>停止生成</Button>
                : <Button type="primary" disabled={!modelEnabled || historyLoading || !question.trim()} onClick={() => void send(question)}>发送</Button>}
            </div>
          </div>
        </Card>

        <Card size="small" className="qa-sources-pane" title="引用来源">
          <div ref={sourcesPanel}><Sources citations={citations} active={active} returnToAnswer={index => returnToAnswer(index, running ? undefined : selectedMessage?.id)} /></div>
        </Card>

        <Card size="small" className="qa-history-pane" title="会话历史">
          <Button block onClick={() => openConversation(undefined)}>新会话</Button>
          <ul className="session-list">
            {conversations.map((c) => (
              <li key={c.id}>
                <button type="button" className={c.id === conversationId ? "session active" : "session"}
                  onClick={() => openConversation(c.id)}>
                  <span>{c.title}</span>
                  <span className="mono session-time">{new Date(c.updatedAt).toLocaleString("zh-CN")}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
