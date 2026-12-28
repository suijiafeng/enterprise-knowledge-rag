import { Card, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { Fragment, useEffect, useState, type Key } from "react";
import type { Candidate, DebugTrace, Stage, StageStatus } from "./fixtures";
import "./debug.css";

const statusView: Record<StageStatus, { color?: string; className?: string; label: string }> = {
  success: { className: "stage-tag-ok", label: "成功" },
  failed: { color: "error", label: "失败" },
  skipped: { color: "default", label: "跳过" },
  cancelled: { color: "warning", label: "取消" },
};

export function totalElapsedMs(stages: Stage[]) {
  return stages.reduce((sum, s) => sum + (s.elapsedMs ?? 0), 0);
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
const score = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const usageLabel: Record<Candidate["usage"], string> = { cited: "引用", context: "入上下文", none: "—" };
const candidateKey = (c: Candidate) => c.chunkId ?? `${c.document}:${c.version}:${c.chunk}:${c.finalRank}`;

function ScoreBar({ value }: { value: number | null }) {
  if (value === null) return "—";
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <span className="score-bar-cell">
      <span className="score-bar-track" aria-hidden="true">
        <span className="score-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="mono">{value.toFixed(2)}</span>
    </span>
  );
}

export function RetrievalDebugPage({ trace, live = false, embedded = false }: { trace: DebugTrace; live?: boolean; embedded?: boolean }) {
  const [expandedKeys, setExpandedKeys] = useState<Key[]>([]);
  useEffect(() => { setExpandedKeys([]); }, [trace.traceId]);

  const toggleKey = (key: Key) => setExpandedKeys((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  const showUsage = !live || trace.candidates.some((c) => c.usage !== "none");
  const primaryIsRerank = trace.candidates.some((c) => c.rerank !== null);
  const maxElapsed = Math.max(0, ...trace.stages.map((s) => s.elapsedMs ?? 0));

  const columns: TableColumnsType<Candidate> = [
    { title: "Chunk", dataIndex: "chunk", render: (v: string) => <span className="chunk-seq">{v}</span> },
    { title: "所属文档", dataIndex: "document", render: (v: string, c) => <>{v} <span className="card-unit">{c.version}</span></> },
    { title: "向量分", dataIndex: "vector", className: "mono", render: (v: number | null) => (primaryIsRerank ? score(v) : <ScoreBar value={v} />) },
    { title: "词法分", dataIndex: "lexical", className: "mono", render: score },
    { title: "融合分", dataIndex: "fused", className: "mono", render: score },
    { title: "重排分", dataIndex: "rerank", className: "mono", render: (v: number | null) => (primaryIsRerank ? <ScoreBar value={v} /> : score(v)) },
    { title: "最终排名", dataIndex: "finalRank", className: "mono", render: (n: number) => `#${n}` },
    ...(showUsage ? [{
      title: "入选",
      dataIndex: "usage",
      render: (u: Candidate["usage"]) => <span className={`usage-${u}`}>{usageLabel[u]}</span>,
    }] : []),
  ];

  return (
    <div className={embedded ? "debug-results" : "page"}>
      {!embedded && <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">检索调试</Typography.Title>
          <Typography.Text type="secondary" className="page-sub">
            {live ? "实时轨迹" : "示例轨迹"}
          </Typography.Text>
        </div>
      </div>}

      <Card
        size="small"
        className="debug-card"
        title={<>检索链路 <span className="card-unit">{seconds(totalElapsedMs(trace.stages))}</span></>}
        extra={<span className="trace-pill mono">{trace.configVersion}</span>}
      >
        <div className="stage-context">
          <span>{trace.question}</span>
          <span>知识库：{trace.knowledgeBase}</span>
          <span>{trace.scopeVersion}</span>
        </div>
        <ol className="stage-flow">
          {trace.stages.map((s, i) => {
            const pct = s.elapsedMs !== null && maxElapsed > 0
              ? Math.max(s.elapsedMs > 0 ? 6 : 0, Math.round((s.elapsedMs / maxElapsed) * 100))
              : 0;
            const isPeak = s.elapsedMs !== null && s.elapsedMs > 0 && s.elapsedMs === maxElapsed;
            return (
              <Fragment key={s.key}>
                {i > 0 && <li className="stage-arrow" aria-hidden="true">→</li>}
                <li className={`stage stage-${s.status}${s.key === "generation" ? " stage-final" : ""}`}>
                  <div className="stage-name">{i + 1} {s.name}</div>
                  <div className="stage-metric">
                    <span className="stage-time mono">{s.elapsedMs === null ? "—" : seconds(s.elapsedMs)}</span>
                    <Tag {...(statusView[s.status].color ? { color: statusView[s.status].color } : {})}
                      {...(statusView[s.status].className ? { className: statusView[s.status].className } : {})}>
                      {statusView[s.status].label}
                    </Tag>
                  </div>
                  <div className="stage-summary">{s.summary}</div>
                  <div className="stage-bar-track" aria-hidden="true">
                    {pct > 0 && (
                      <div
                        className={`stage-bar-fill${s.status === "failed" ? " stage-bar-failed" : isPeak ? " stage-bar-peak" : ""}`}
                        style={{ width: `${pct}%` }}
                      />
                    )}
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ol>
      </Card>

      <Card
        size="small"
        className="debug-card"
        title="候选切块得分"
      >
        <Table<Candidate>
          size="small"
          pagination={false}
          rowKey={candidateKey}
          dataSource={trace.candidates}
          scroll={{ x: 760 }}
          rowClassName={(c) => [c.usage === "cited" ? "row-cited" : "", c.text ? "debug-row-expandable" : ""].filter(Boolean).join(" ")}
          onRow={(record) => (!record.text ? {} : {
            onClick: (event) => {
              if (window.getSelection?.()?.toString()) return;
              if ((event.target as HTMLElement | null)?.closest("button, a, input, textarea, select")) return;
              toggleKey(candidateKey(record));
            },
          })}
          expandable={{
            expandedRowKeys: expandedKeys,
            onExpand: (_expanded, record) => toggleKey(candidateKey(record)),
            rowExpandable: (c) => Boolean(c.text),
            expandedRowRender: (c, _index, _indent, expanded) => (!expanded ? null : (
              <div className="debug-chunk-detail">
                <div className="debug-chunk-meta">
                  {(c.context || c.heading) && <span>{c.context || c.heading}</span>}
                  {c.startOffset !== undefined && c.endOffset !== undefined && (
                    <span className="mono card-unit">[{c.startOffset}, {c.endOffset})</span>
                  )}
                </div>
                <div className="debug-chunk-text">{c.text}</div>
              </div>
            )),
          }}
          columns={columns}
        />
        <details className="help-disclosure">
          <summary>得分说明</summary>
          <p>{showUsage ? "仅显示授权范围内候选；「引用」表示回答使用的切块，跳过的阶段显示 —" : "仅显示授权范围内候选；跳过的阶段显示 —"}</p>
        </details>
      </Card>

      <details className="help-disclosure">
        <summary>本次检索参数</summary>
        <div className="card-unit mono">轨迹编号 {trace.traceId}</div>
        <dl className="param-grid">
          {trace.params.map((p) => (
            <div key={p.label} className="param-row">
              <dt>{p.label}</dt>
              <dd>{p.value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
