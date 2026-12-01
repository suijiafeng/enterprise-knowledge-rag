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

const VALIDATED_NOTE = "来源信息检查通过，请核对内容";
const HISTORY_PAGE = 2;

function Sources({ citations, active }: { citations: Citation[]; active: number | undefined }) {
  if (citations.length === 0) return <Typography.Text type="secondary">选择一条回答查看来源。</Typography.Text>;
  const cited = citedSources(citations);
  if (cited.length === 0) return <Typography.Text type="secondary">这条回答没有引用来源。</Typography.Text>;
  return (
    <>
      {cited.map((c) => (
        <div key={`${c.versionId}-${c.index}`} data-qa-citation={c.index} tabIndex={-1} className={active === c.index ? "source-card active" : "source-card"}>
          <div className="source-head">
            <span className="chunk-seq">#{c.index}</span>
            <span className="source-title">{c.title}</span>
          </div>
          <div className="chunk-text">{c.excerpt}</div>
        </div>
      ))}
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
  const { panel: sourcesPanel, jumpToCitation } = useCitationJump();
  const [active, setActive] = useState<number>();
  const notice = useNotice();
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [stream, dispatch] = useReducer(chatReducer, initialChatState);
  const abort = useRef<AbortController>(undefined);
  const gate = useRef(createRequestGate());

  /** 放弃当前请求：中止它，忽略其迟到的事件并清空草稿。 */
  const leave = useCallback(() => {
    abort.current?.abort();
    gate.current.invalidate();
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

  // 新消息或流式内容到达时滚到最新一条；输入框固定在底部。
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = thread.current;
    if (el && typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight });
  }, [history, stream.text, stream.status]);

  const selectedMessage = history.find((m) => m.id === selected);
  const citations = visibleCitations(running, stream.citations, selectedMessage);

  return (
    <div className="page qa-page qa-workbench">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">问答工作台</Typography.Title>
          <Typography.Text type="secondary" className="page-sub">已连接本地服务 · 回答只依据当前授权且生效的版本</Typography.Text>
        </div>
      </div>
      {!modelEnabled && <Alert type="warning" showIcon className="scaffold-alert" title="服务端未配置对话模型" description="设置 ZHIKU_CHAT_PROVIDER=ollama 后重启服务。" />}
      <div className="qa-grid">
        <Card size="small" className="qa-main">
          <div className="qa-thread" ref={thread}>
          {historyLoading && <LoadingList rows={3} />}
          {!historyLoading && history.length === 0 && stream.status === "idle" && (
            <EmptyState icon="chat" title="暂无问答记录" description="输入问题开始提问；回答只依据当前授权且生效的版本。" />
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
                    <AnswerText text={m.answer ?? ""} citationCount={m.citations.length} activeIndex={m.id === selected ? active : undefined} onCite={setActive} onOpenCitation={(index) => { if (!running) { setSelected(m.id); jumpToCitation(index); } }} />
                    <div className="answer-foot">
                      <Tag>{VALIDATED_NOTE}</Tag>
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
                    <Button className="stop-btn" onClick={stop}>■ 停止生成</Button>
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
          <div className="composer">
            <Input.TextArea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={2000}
              placeholder={modelEnabled ? "输入问题…（Enter 发送，Shift+Enter 换行）" : "对话模型未配置"} disabled={!modelEnabled || running || historyLoading}
              aria-label="问题输入"
              onKeyDown={(e) => {
                // 输入法组字时的 Enter 只用于确认候选词
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                void send(question);
              }} />
            <div className="composer-foot">
              <span>混合检索 · 相关性门槛 · 重排 · 引用核对</span>
              <Button type="primary" disabled={!modelEnabled || running || historyLoading || !question.trim()} onClick={() => void send(question)}>发送</Button>
            </div>
          </div>
        </Card>

        <Card size="small" className="qa-sources-pane" title="引用来源">
          <div ref={sourcesPanel}><Sources citations={citations} active={active} /></div>
        </Card>

        <Card size="small" className="qa-history-pane" title="会话历史">
          <Button type="primary" block onClick={() => openConversation(undefined)}>+ 新会话</Button>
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
