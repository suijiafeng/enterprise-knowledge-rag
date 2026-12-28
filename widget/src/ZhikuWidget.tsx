import { Fragment, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { rateMessage, streamChat, type FeedbackReason } from "./chatClient.js";
import { clearPending, loadPending, lookupChatRequest, recoveryAction } from "./chatRecovery.js";
import type { AccessTokenGetter, Citation } from "./contracts.js";
import { WIDGET_CSS } from "./widgetStyles.js";

export interface ZhikuWidgetProps {
  /** 同源或白名单内的后端问答 URL（…/api/chat）；绝不是模型提供方 URL。 */
  endpoint: string;
  knowledgeBaseId: string;
  /** 每次请求获取的短期 widget token（由宿主后端调用 POST /api/widget-tokens）。此处从不存储。 */
  getAccessToken?: AccessTokenGetter;
  title?: string;
  subtitle?: string;
  greeting?: string;
  quickQuestions?: string[];
  /** 品牌色，格式为 #rgb 或 #rrggbb；其他值回退为 #2f5bd3。 */
  themeColor?: string;
  defaultOpen?: boolean;
}

// 只查询原请求，覆盖服务端默认 150 秒的生成时限。
const RESTORE_INTERVAL = 2000;
const MAX_RECHECKS = 75;
const DEFAULT_THEME = "#2f5bd3";
const MOBILE_QUERY = "(max-width: 480px)";
const REASONS: { key: FeedbackReason; label: string }[] = [
  { key: "WRONG", label: "答错了" },
  { key: "MISSING", label: "没答到" },
  { key: "BAD_CITATION", label: "引用不对" },
  { key: "SHOULD_REFUSE", label: "应该拒答" },
  { key: "OUTDATED", label: "内容过期" },
];

export const normalizeTheme = (color: string | undefined) =>
  color && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : DEFAULT_THEME;

type Turn = {
  id: number;
  question: string;
  state: "running" | "complete" | "refused" | "failed" | "cancelled";
  text: string;
  citations: Citation[];
  recovered?: boolean;
  error?: string | undefined;
  messageId?: string;
  rating?: "up" | "down";
  picking?: boolean;
};

/** 渲染不可信的回答文本；只有存在对应引用的 [n] 标记才会变成可展开开关。 */
function AnswerBody({ turn, open, onToggle }: { turn: Turn; open: number | undefined; onToggle: (n: number) => void }) {
  const parts = turn.text.split(/(\[\d+\])/u);
  const source = open === undefined ? undefined : turn.citations[open - 1];
  return (
    <>
      <div>
        {parts.map((part, i) => {
          const n = Number(/^\[(\d+)\]$/u.exec(part)?.[1] ?? NaN);
          return n >= 1 && n <= turn.citations.length ? (
            <button key={i} type="button" className="zhiku-cite" aria-expanded={open === n} aria-label={`来源 ${n}`} onClick={() => onToggle(n)}>[{n}]</button>
          ) : <Fragment key={i}>{part}</Fragment>;
        })}
      </div>
      {source && (
        <div className="zhiku-source">
          <strong><span className="zhiku-source-index">[{open}]</span> {source.title}</strong>
          <p>{source.excerpt}</p>
        </div>
      )}
      <p className="zhiku-note">{turn.recovered && turn.citations.length === 0 ? "已恢复回答，来源暂不可展开" : "来源信息检查通过，请核对内容"}</p>
    </>
  );
}

/**
 * 可嵌入的问答组件（设计稿第 12 页）。流式输出时显示草稿，但只保留到达 validated + done 的回答；
 * 错误和取消会丢弃回答。会话只保存在组件内存中。
 */
export function ZhikuWidget({
  endpoint, knowledgeBaseId, getAccessToken, title = "知库问答", subtitle = "", themeColor,
  greeting = "查询制度与流程", quickQuestions = [], defaultOpen = false,
}: ZhikuWidgetProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [fullScreen, setFullScreen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const viewport = window.matchMedia(MOBILE_QUERY);
    const update = (event: MediaQueryListEvent) => setFullScreen(event.matches);
    setFullScreen(viewport.matches);
    viewport.addEventListener("change", update);
    return () => viewport.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (open && (!wasOpen.current || (fullScreen && !panel.current?.contains(document.activeElement)))) {
      const target = questionInput.current?.disabled ? panel.current?.querySelector<HTMLButtonElement>(".zhiku-close") : questionInput.current;
      target?.focus({ preventScroll: true });
    } else if (!open && wasOpen.current) {
      launcher.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, fullScreen]);
  // 一次性提示（反馈成功 / 失败）：面板顶部浮出，几秒后自动消失，与管理端的 message 一致。
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "error" }>();
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const notify = (text: string, kind: "ok" | "error") => {
    clearTimeout(toastTimer.current);
    setToast({ text, kind });
    toastTimer.current = setTimeout(() => setToast(undefined), kind === "error" ? 4000 : 2500);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  // 手机全屏时限制焦点；桌面允许继续使用宿主页面。
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const inside = panel.current?.contains(document.activeElement) ?? false;
      if (e.key === "Escape" && (inside || fullScreen)) {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (!fullScreen || e.key !== "Tab") return;
      const controls = panel.current?.querySelectorAll<HTMLElement>("button:not([disabled]), textarea:not([disabled])");
      const first = controls?.[0], last = controls?.[controls.length - 1];
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, fullScreen]);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [expanded, setExpanded] = useState<{ turn: number; n: number }>();
  const [recovery, setRecovery] = useState<"waiting" | "retry">();
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const conversation = useRef<string | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  // 读者离底部较远时不跟随新内容滚动，以免打断阅读
  const followBottom = useRef(true);
  const running = turns.some((t) => t.state === "running");
  const tokenOpts = getAccessToken ? { getAccessToken } : {};
  const tokenGetter = useRef(getAccessToken);
  tokenGetter.current = getAccessToken;

  // 宿主切换知识库或接口地址后：中止在途请求、清空对话并作废迟到回调，不把旧会话带到新库。
  const context = useRef(0);
  useEffect(() => {
    context.current++;
    controller.current?.abort();
    controller.current = null;
    conversation.current = undefined;
    setTurns([]);
    setExpanded(undefined);
    const pending = loadPending(knowledgeBaseId);
    const key = context.current;
    setRecovery(undefined);
    if (pending) {
      const restore = new AbortController();
      controller.current = restore;
      let timer: ReturnType<typeof setTimeout>;
      let attempts = 0;
      const current = () => !restore.signal.aborted && key === context.current &&
        loadPending(knowledgeBaseId)?.requestId === pending.requestId;
      const lookup = async () => {
        if (!current()) return;
        try {
          const view = await lookupChatRequest({
            endpoint,
            requestId: pending.requestId,
            signal: restore.signal,
            getAccessToken: async () => tokenGetter.current?.(),
          });
          if (!current()) return;
          if (view && !view.hidden && recoveryAction(view.status) === "wait") {
            if (view.status === "interrupted" || attempts++ >= MAX_RECHECKS) {
              setRecovery("retry");
              return;
            }
            setRecovery("waiting");
            timer = setTimeout(lookup, RESTORE_INTERVAL);
            return;
          }
          setRecovery(undefined);
          clearPending();
          if (!view || view.hidden || recoveryAction(view.status) !== "show" || !view.answer) return;
          if (view.conversationId) conversation.current = view.conversationId;
          setTurns([{
            id: 1,
            question: view.question || pending.question,
            state: "complete",
            text: view.answer,
            citations: [],
            recovered: true,
            ...(view.messageId ? { messageId: view.messageId } : {}),
          }]);
        } catch {
          if (current()) setRecovery("retry");
        }
      };
      restore.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      void lookup();
    }
    return () => controller.current?.abort();
  }, [endpoint, knowledgeBaseId, lookupAttempt]);
  useEffect(() => {
    if (followBottom.current) body.current?.scrollTo?.({ top: body.current.scrollHeight });
  }, [turns]);

  const update = (id: number, patch: Partial<Turn> | ((t: Turn) => Partial<Turn>)) =>
    setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...(typeof patch === "function" ? patch(t) : patch) } : t)));

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || running) return;
    const id = Date.now();
    const key = context.current;
    // 用户已经开始新问题，迟到的恢复结果不能改写对话或清除新请求编号。
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setRecovery(undefined);
    followBottom.current = true;
    setQuestion("");
    setTurns((all) => [...all, { id, question: q, state: "running", text: "", citations: [] }]);
    const outcome = await streamChat({
      endpoint,
      request: conversation.current ? { question: q, kbId: knowledgeBaseId, conversationId: conversation.current } : { question: q, kbId: knowledgeBaseId },
      signal: abort.signal,
      ...tokenOpts,
      onEvent: (e) => {
        if (e.event === "draft") update(id, (t) => ({ text: t.text + e.data.text }));
      },
    });
    // 等待期间宿主已切换上下文：这条结果属于旧对话，丢弃。
    if (key !== context.current) return;
    if (outcome.status === "complete") {
      if (outcome.conversationId) conversation.current = outcome.conversationId;
      update(id, { state: "complete", text: outcome.text, citations: outcome.citations, ...(outcome.messageId ? { messageId: outcome.messageId } : {}) });
    } else if (outcome.status === "cancelled") {
      update(id, { state: "cancelled", text: "", citations: [] });
    } else if (outcome.error.code === "NO_EVIDENCE") {
      // 资料不足是正常回答，不按错误显示。
      update(id, { state: "refused", text: outcome.error.message, citations: [] });
    } else {
      update(id, { state: "failed", text: "", citations: [],
        error: `${outcome.error.message}（${outcome.error.code}）${outcome.error.retryable ? "，可稍后重新提问" : ""}` });
    }
  };

  const rate = async (turn: Turn, rating: "up" | "down", reason?: FeedbackReason) => {
    if (!turn.messageId) return;
    const result = await rateMessage({ endpoint, messageId: turn.messageId, rating, ...(reason ? { reason } : {}), ...tokenOpts });
    if (result.ok) {
      update(turn.id, { rating, picking: false });
      notify("已收到反馈，谢谢", "ok");
    } else {
      notify("反馈提交失败，请稍后再试", "error");
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const style = { "--zhiku-primary": normalizeTheme(themeColor) } as CSSProperties;

  return (
    <div className="zhiku-root" style={style}>
      <style>{WIDGET_CSS}</style>
      {!open && (
        <button ref={launcher} type="button" className="zhiku-launcher" aria-label="打开知库问答" onClick={() => setOpen(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 18l-3 3V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7z" />
          </svg>
        </button>
      )}
      {open && (
        <section ref={panel} className="zhiku-panel" role="dialog" aria-label={title} aria-modal={fullScreen || undefined}>
          <header className="zhiku-header">
            <span className="zhiku-logo" aria-hidden="true">知</span>
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="zhiku-close" aria-label="关闭" onClick={() => setOpen(false)}>×</button>
          </header>
          {toast && <div className={`zhiku-toast zhiku-toast-${toast.kind}`} role="status" aria-live="polite">{toast.text}</div>}
          <div className="zhiku-body" ref={body} onScroll={(e) => {
            const el = e.currentTarget;
            followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}>
            {recovery === "waiting" && <div role="status">上次回答仍在生成。可以等候，也可以直接提新问题。</div>}
            {recovery === "retry" && (
              <div className="zhiku-quick">
                <span role="status">暂时查不到上次回答。</span>
                <button type="button" className="zhiku-chip" onClick={() => setLookupAttempt(n => n + 1)}>重新查询上次回答</button>
              </div>
            )}
            {!recovery && turns.length === 0 && <p className="zhiku-intro">{greeting}</p>}
            {!recovery && turns.length === 0 && quickQuestions.length > 0 && (
              <div className="zhiku-quick">
                {quickQuestions.map((q) => <button key={q} type="button" className="zhiku-chip" onClick={() => void ask(q)}>{q}</button>)}
              </div>
            )}
            {turns.map((t) => (
              <Fragment key={t.id}>
                <div className="zhiku-user">{t.question}</div>
                <div className="zhiku-bot" role={t.state === "running" ? "status" : undefined} aria-live="polite">
                  {t.state === "running" && <div>{t.text || "正在检索与生成…"}</div>}
                  {t.state === "complete" && (
                    <>
                      <AnswerBody turn={t} open={expanded?.turn === t.id ? expanded.n : undefined}
                        onToggle={(n) => setExpanded((cur) => (cur?.turn === t.id && cur.n === n ? undefined : { turn: t.id, n }))} />
                      {t.messageId && (
                        <div className="zhiku-feedback">
                          <span>有帮助吗？</span>
                          <button type="button" aria-pressed={t.rating === "up"} onClick={() => void rate(t, "up")}>赞</button>
                          <button type="button" aria-pressed={t.rating === "down"} onClick={() => update(t.id, { picking: !t.picking })}>踩</button>
                          {t.picking && REASONS.map((r) => (
                            <button key={r.key} type="button" onClick={() => void rate(t, "down", r.key)}>{r.label}</button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  {t.state === "refused" && <div className="zhiku-refused">{t.text}</div>}
                  {t.state === "cancelled" && <div>已停止，未完成的回答已丢弃。</div>}
                  {t.state === "failed" && <div className="zhiku-error" role="alert">{t.error}</div>}
                </div>
              </Fragment>
            ))}
          </div>
          <form className="zhiku-form" onSubmit={submit}>
            <textarea ref={questionInput} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={2000} rows={2} aria-label="问题"
              placeholder="输入问题…" disabled={running}
              onKeyDown={(e) => {
                // 输入法组字时的 Enter 只用于确认候选词
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                void ask(question);
              }} />
            {running
              ? <button type="button" className="zhiku-stop" onClick={() => controller.current?.abort()}>停止生成</button>
              : <button type="submit" className="zhiku-send" disabled={!question.trim()}>发送</button>}
          </form>
        </section>
      )}
    </div>
  );
}
