import { Alert, Button, Card, Typography } from "antd";
import { useEffect, useId, useReducer, useRef, useState } from "react";
import { AnswerText } from "./AnswerText";
import { useCitationJump } from "./useCitationJump";
import { chatReducer, citedSources, initialChatState, type Citation } from "./chatState";
import type { QaData, Source } from "./fixtures";
import "./workbench.css";

const VALIDATED_NOTE = "来源信息检查通过，请核对内容";
const REPLAY_STEP_MS = 180;

function sameExcerpt(a: Citation, b: Source) {
  return a.documentId === b.documentId && a.versionId === b.versionId && a.excerpt === b.excerpt;
}

function SearchDetails({ source }: { source: Source }) {
  return (
    <details className="source-detail">
      <summary>检索详情</summary>
      <span>片段 {source.chunk} · 相似度 {source.similarity.toFixed(2)}</span>
    </details>
  );
}

export function QaWorkbench({ data }: { data: QaData }) {
  const [sessionId, setSessionId] = useState(data.sessions[0]?.id);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [replayOpen, setReplayOpen] = useState(false);
  const replayId = useId();
  const { panel: sourcesPanel, jumpToCitation, returnToAnswer } = useCitationJump();
  const revealCitation = (index: number, origin: HTMLButtonElement) => {
    setSourcesOpen(true);
    jumpToCitation(index, origin);
  };
  const [active, setActive] = useState<number | undefined>();
  const [stream, dispatch] = useReducer(chatReducer, initialChatState);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const replay = () => {
    clearTimers();
    dispatch({ type: "start", question: data.sample.question });
    data.replay.forEach((event, i) => {
      timers.current.push(window.setTimeout(() => dispatch({ type: "event", event }), (i + 1) * REPLAY_STEP_MS));
    });
  };
  const stop = () => {
    clearTimers();
    dispatch({ type: "cancel" });
  };

  const isSample = sessionId !== undefined && sessionId === data.sessions[0]?.id;
  const selectSession = (id: string) => {
    if (id === sessionId) return;
    clearTimers();
    dispatch({ type: "reset" });
    setSessionId(id);
    setActive(undefined);
    setReplayOpen(false);
  };
  const cited = citedSources(data.sample.citations);
  const extra = data.sources.filter((source) => !cited.some((c) => sameExcerpt(c, source)));
  const running = stream.status === "streaming" || stream.status === "validated";
  const cols = ["qa-grid", historyOpen ? "" : "no-history", sourcesOpen ? "" : "no-sources"].join(" ");

  return (
    <div className="page qa-page qa-workbench qa-sample">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">问答工作台</Typography.Title>
          <Typography.Text type="secondary" className="page-sub">示例会话</Typography.Text>
        </div>
      </div>

      <div className={cols}>
        <Card size="small" className="qa-main">
          <div className="qa-thread">
          <div className="qa-toggles">
            {!historyOpen && <Button size="small" onClick={() => setHistoryOpen(true)}>› 会话历史</Button>}
            {!sourcesOpen && <Button size="small" onClick={() => setSourcesOpen(true)}>检索来源 ‹</Button>}
          </div>
          {isSample ? (
            <>
              <div className="bubble-user">{data.sample.question}</div>
              <div className="answer-card">
                <div className="answer-head">
                  <div className="answer-name">知库助手</div>
                </div>
                <AnswerText text={data.sample.answer} citations={data.sample.citations} activeIndex={active} onCite={setActive} onOpenCitation={revealCitation} />
                <div className="answer-foot">
                  <span className="qa-validation">{VALIDATED_NOTE}</span>
                </div>
              </div>
            </>
          ) : (
            <Typography.Paragraph type="secondary" className="qa-empty">此示例暂无问答</Typography.Paragraph>
          )}

          {isSample && <Button type="text" size="small" className="qa-replay-toggle" aria-expanded={replayOpen}
            aria-controls={replayId} onClick={() => setReplayOpen((open) => !open)}>离线回放</Button>}
          {isSample && replayOpen && <div id={replayId} className="replay-card">
            {stream.status === "idle" && <Button aria-label={`体验示例问题：${data.sample.question}`} onClick={replay}>{data.sample.question}</Button>}
            {running && (
              <>
                <p className="answer-text">{stream.text || "正在生成回答…"}<span className="caret" aria-hidden="true" /></p>
                <Button className="stop-btn" onClick={stop}>停止生成</Button>
              </>
            )}
            {stream.status === "complete" && (
              <>
                <AnswerText text={stream.text} citations={stream.citations} activeIndex={active} onCite={setActive} onOpenCitation={revealCitation} />
                <span className="qa-validation">{VALIDATED_NOTE}</span>
                <Button size="small" onClick={replay}>再次回放</Button>
              </>
            )}
            {stream.status === "cancelled" && (
              <Alert type="info" showIcon title="已停止生成，未完成的回答已丢弃" action={<Button size="small" onClick={replay}>再次回放</Button>} />
            )}
            {stream.status === "failed" && (
              <Alert type="error" showIcon title={`生成失败（${stream.error?.code ?? "UNKNOWN"}），回答已丢弃`} action={<Button size="small" onClick={replay}>再次回放</Button>} />
            )}
          </div>}
          </div>
          <div className="qa-sample-foot">登录后可提问</div>
        </Card>

        {sourcesOpen && (
          <Card size="small" className="qa-sources-pane" title="检索来源" extra={<Button type="text" size="small" aria-label="收起检索来源" onClick={() => setSourcesOpen(false)}>›</Button>}>
            <div ref={sourcesPanel}>
              {!isSample ? <Typography.Text type="secondary">暂无引用来源</Typography.Text> : (
                <>
                  {cited.map((c) => {
                    const source = data.sources.find((s) => sameExcerpt(c, s));
                    const back = returnToAnswer(c.index);
                    return (
                      <div key={c.index} data-qa-citation={c.index} tabIndex={-1}
                        className={active === c.index ? "source-card active" : "source-card"}>
                        <div className="source-head">
                          <span className="chunk-seq">[{c.index}]</span>
                          <span className="source-title">{c.title}</span>
                          {back && <Button type="link" size="small" onClick={back}>返回回答</Button>}
                        </div>
                        <div className="chunk-text">{c.excerpt}</div>
                        {source && <SearchDetails source={source} />}
                      </div>
                    );
                  })}
                  {extra.length > 0 && (
                    <details className="source-detail">
                      <summary>未引用的检索结果（{extra.length}）</summary>
                      {extra.map((source) => (
                        <div key={source.chunk} className="source-card">
                          <div className="source-title">{source.title}</div>
                          <div className="chunk-text">{source.excerpt}</div>
                          <SearchDetails source={source} />
                        </div>
                      ))}
                    </details>
                  )}
                </>
              )}
            </div>
          </Card>
        )}

        {historyOpen && (
          <Card size="small" className="qa-history-pane" title="会话历史" extra={<Button type="text" size="small" aria-label="收起会话历史" onClick={() => setHistoryOpen(false)}>‹</Button>}>
            <ul className="session-list">
              {data.sessions.map((s) => (
                <li key={s.id}>
                  <button type="button" className={s.id === sessionId ? "session active" : "session"} aria-current={s.id === sessionId} onClick={() => selectSession(s.id)}>
                    <span>{s.title}</span>
                    <span className="mono session-time">{s.updatedAt}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
