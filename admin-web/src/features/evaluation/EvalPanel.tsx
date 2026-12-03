import { Button, Card, Checkbox, Col, InputNumber, Row, Select, Table, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { ApiError, type ApiClient, type EvalCase, type EvalResult, type EvalRun, type EvalSettings } from "../../api/client";
import { ColumnChart, RatioChart } from "../../components/ColumnChart";
import { MetricStrip } from "../../components/MetricStrip";
import { EmptyState, ErrorState } from "../../components/StateViews";
import { formatInstant } from "../../format";
import { metricCards } from "./LiveEvaluation";
import { DEFINITIONS, barValue, decimal, highlightChunk, isLowSample, latencyRows, metricRows, parameterRows, ratioText } from "./evaluationPanelUtils";

const JUDGE: Record<string, string> = { llm: "LLM 评审", simulated: "模拟评审（词面）" };
const CITATION: Record<string, string> = { ok: "引用编号可核对", none: "没有引用编号", "out-of-range": "引用编号越界" };

function MetricBars({ run }: { run: EvalRun }) {
  const items = [
    { key: "hit" as const, label: "Hit@K", text: ratioText(run.summary.hit.num, run.summary.hit.den) },
    { key: "recall" as const, label: "Recall@K", text: ratioText(run.summary.recall.num, run.summary.recall.den) },
    { key: "mrr" as const, label: "MRR", text: decimal(run.summary.mrr) },
    { key: "faithfulness" as const, label: "忠实度", text: decimal(run.summary.faithfulness) },
    { key: "relevance" as const, label: "相关性", text: decimal(run.summary.relevance) },
  ];
  return <RatioChart label="本次运行的比例" items={items.map((item) => ({ ...item, value: barValue(run.summary, item.key) }))} />;
}

function LatencyChart({ results }: { results: EvalResult[] }) {
  const rows = latencyRows(results);
  if (rows.length === 0) return <EmptyState icon="chart" title="没有可绘制的延迟" description="计入分母的用例才会出现在这里。" />;
  const slowest = Math.max(...rows.map((row) => row.latencyMs));
  return (
    <ColumnChart
      label="各题检索延迟"
      points={rows.map((row) => ({
        key: row.caseId,
        label: row.question.length > 8 ? `${row.question.slice(0, 8)}…` : row.question,
        value: row.latencyMs,
        detail: `${row.question}，检索 ${row.latencyMs} 毫秒`,
        tone: row.latencyMs === slowest && rows.length > 1 ? "alert" : "neutral",
      }))}
    />
  );
}

function ChunkText({ text, chunkStart, versionId, spans }: { text: string; chunkStart: number; versionId: string; spans: { versionId: string; startOffset: number; endOffset: number }[] }) {
  const parts = highlightChunk(text, chunkStart, versionId, spans);
  return <div className="eval-chunk">{parts.map((part, index) => part.hit ? <mark key={index} className="eval-hit">{part.text}</mark> : <span key={index}>{part.text}</span>)}</div>;
}

export function EvalPanel({ client, kbId, cases, refreshKey }: { client: ApiClient; kbId: string; cases: EvalCase[]; refreshKey: number }) {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [settings, setSettings] = useState<EvalSettings>();
  const [selectedId, setSelectedId] = useState<string>();
  const [compareId, setCompareId] = useState<string>();
  const [detailId, setDetailId] = useState<string>();
  const [onlyLow, setOnlyLow] = useState(false);
  const [threshold, setThreshold] = useState(0.6);
  const [k, setK] = useState(5);
  const [contextChunks, setContextChunks] = useState<number | null>(null);
  const [generate, setGenerate] = useState(false);
  const [rerank, setRerank] = useState(false);
  const [rerankPool, setRerankPool] = useState<number | null>(null);
  const [judge, setJudge] = useState<"" | "llm" | "simulated">("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<ApiError>();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listed, current] = await Promise.all([client.evalRuns(kbId), client.evalSettings(kbId)]);
      setRuns(listed);
      setSettings(current);
      setSelectedId((id) => id && listed.some((run) => run.id === id) ? id : listed[0]?.id);
      setCompareId((id) => id && listed.some((run) => run.id === id) ? id : listed[1]?.id);
      setError(undefined);
      setLoadFailed(false);
    } catch (cause) {
      setLoadFailed(true);
      setError(cause instanceof ApiError ? cause : new ApiError(0, "NETWORK", "请求失败"));
    } finally {
      setLoading(false);
    }
  }, [client, kbId]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const selected = runs.find((run) => run.id === selectedId);
  const compared = runs.find((run) => run.id === compareId);
  const visible = selected ? (onlyLow ? selected.results.filter((result) => isLowSample(result, threshold)) : selected.results) : [];
  const detail = visible.find((result) => result.caseId === detailId) ?? visible[0];
  const evidence = cases.find((item) => item.id === detail?.caseId)?.evidence ?? [];

  const execute = async () => {
    setBusy(true);
    setError(undefined);
    setLoadFailed(false);
    try {
      const run = await client.runEvaluation(kbId, {
        k,
        ...(contextChunks ? { contextChunks } : {}),
        ...(generate ? { generate: true } : {}),
        ...(generate && judge ? { judge } : {}),
        ...(rerank ? { rerank: true, ...(rerankPool ? { rerankPool } : {}) } : {}),
      });
      setSelectedId(run.id);
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause : new ApiError(0, "NETWORK", "请求失败"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <div className="scaffold-alert"><ErrorState code={error.code} message={error.message} requestId={error.requestId} onRetry={loadFailed ? () => void load() : undefined} /></div>}
      <Card size="small" className="side-card" title="运行参数">
        <div className="eval-toolbar">
          <InputNumber min={1} max={settings?.maxK ?? 30} value={k} onChange={(value) => setK(value ?? 1)} addonBefore="召回 K" aria-label="召回 K" />
          <InputNumber min={1} max={settings?.maxContextChunks ?? 10} value={contextChunks} onChange={(value) => setContextChunks(typeof value === "number" ? value : null)}
            addonBefore="入模切块" placeholder={settings ? `默认 ${Math.min(settings.defaultContextChunks, k)}` : "默认"} aria-label="入模切块" />
          <Checkbox checked={rerank} onChange={(event) => setRerank(event.target.checked)}>重排</Checkbox>
          <InputNumber min={k} max={settings?.maxK ?? 30} value={rerankPool} disabled={!rerank}
            onChange={(value) => setRerankPool(typeof value === "number" ? value : null)}
            addonBefore="重排前" placeholder={rerank ? `默认 ${Math.min(settings?.maxK ?? 30, Math.max(k, k * 4))}` : "关闭"} aria-label="重排前条数" />
          <Checkbox checked={generate} onChange={(event) => setGenerate(event.target.checked)}>同时生成回答</Checkbox>
          <Select value={judge} onChange={setJudge} disabled={!generate} aria-label="评审方式" style={{ minWidth: 180 }}
            options={[{ value: "", label: "有模型则用 LLM 评审" }, { value: "llm", label: "LLM 评审" }, { value: "simulated", label: "模拟评审（词面）" }]} />
          <Button type="primary" loading={busy} disabled={loading} onClick={() => void execute()}>运行评测</Button>
        </div>
        <details className="help-disclosure">
          <summary>运行环境</summary>
          <div>
            切块 {settings ? `${settings.chunkStrategy} ${settings.chunkMaxChars}/${settings.chunkOverlap}` : "读取中"} · 重排 {settings?.rerank ?? "字符二元组 BM25 与向量分加权"}
            {settings ? ` · 对话模型 ${settings.chatConfigured ? settings.chatModel : "未配置"}` : ""}
          </div>
        </details>
      </Card>

      {loading && !selected && <div role="status" className="state-pad card-unit">正在读取运行记录…</div>}
      {!selected && !loading && !error && <EmptyState icon="chart" title="尚无评测运行" description="批准用例后运行评测" />}

      {selected && (
        <>
          <Typography.Text type="secondary" className="page-sub">
            运行 <span className="mono" title={selected.id}>{selected.id.slice(0, 8)}</span> · {formatInstant(selected.createdAt)} · K {selected.k}
            {selected.generate ? ` · 生成 ${JUDGE[selected.judge ?? ""] ?? selected.judge ?? "未评审"}` : " · 仅检索"}
            {selected.summary.indexChangedDuringRun ? " · 运行期间索引发生过变化" : ""}
          </Typography.Text>
          <MetricStrip items={metricCards(selected.summary, selected.k).map((card) => ({ title: card.title, value: card.value, note: card.sub, trend: "flat" as const }))} />
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={12}>
              <Card size="small" title="本次运行的指标">
                <MetricBars run={selected} />
              </Card>
            </Col>
            <Col xs={24} xl={12}>
              <Card size="small" title="各题检索延迟（毫秒）">
                <LatencyChart results={selected.results} />
              </Card>
            </Col>
          </Row>
        </>
      )}

      {runs.length > 0 && (
        <Card size="small" className="side-card" title="运行列表">
          <Table<EvalRun> size="small" rowKey="id" pagination={false} dataSource={runs} scroll={{ x: 860 }}
            rowClassName={(run) => run.id === selectedId ? "row-selected" : ""}
            onRow={(run) => ({ onClick: () => setSelectedId(run.id) })}
            columns={[
              { title: "时间", dataIndex: "createdAt", className: "mono", render: (value: string, run) => (
                <Button type="link" size="small" className="eval-row-select" aria-label={`查看运行 ${formatInstant(value)}，召回 ${run.k}`}
                  aria-pressed={run.id === selectedId} onClick={() => setSelectedId(run.id)}>{formatInstant(value)}</Button>
              ) },
              { title: "K", dataIndex: "k", className: "mono" },
              { title: "入模", dataIndex: "contextChunks", className: "mono", render: (value: number | null) => value ?? "—" },
              { title: "重排", key: "rerank", render: (_, run) => run.rerankEnabled ? `前 ${run.rerankPool ?? "—"}` : "关闭" },
              { title: "评审", dataIndex: "judge", render: (value: string | null, run) => run.generate ? (JUDGE[value ?? ""] ?? value ?? "—") : "未生成" },
              { title: "Hit", key: "hit", className: "mono", render: (_, run) => `${run.summary.hit.num}/${run.summary.hit.den}` },
              { title: "Recall", key: "recall", className: "mono", render: (_, run) => `${run.summary.recall.num}/${run.summary.recall.den}` },
              { title: "MRR", key: "mrr", className: "mono", render: (_, run) => decimal(run.summary.mrr) },
              { title: "忠实度", key: "faith", className: "mono", render: (_, run) => decimal(run.summary.faithfulness) },
              { title: "P95", key: "p95", className: "mono", render: (_, run) => run.summary.p95Ms == null ? "—" : `${run.summary.p95Ms}` },
            ]} />
        </Card>
      )}

      {runs.length > 0 && <Card size="small" className="side-card" title="两次运行对比">
        <div className="eval-compare-selectors">
          <label><span>左侧运行</span>
            <Select aria-label="对比左侧运行" value={selectedId} onChange={setSelectedId}
              options={runs.map((run) => ({ value: run.id, label: `K=${run.k} · ${formatInstant(run.createdAt)}` }))} />
          </label>
          <label><span>右侧运行</span>
            <Select aria-label="对比右侧运行" value={compareId} onChange={setCompareId}
              options={runs.map((run) => ({ value: run.id, label: `K=${run.k} · ${formatInstant(run.createdAt)}` }))} />
          </label>
        </div>
        {runs.length < 2 || !selected || !compared || selected.id === compared.id ? (
          <EmptyState icon="chart" title="需要两次不同的运行" description="选择两次已保存的运行进行对比" />
        ) : (
          <>
            <Table size="small" pagination={false} rowKey="key" scroll={{ x: 560 }} dataSource={[...parameterRows(selected, compared), ...metricRows(selected, compared)]}
              columns={[
                { title: "项目", dataIndex: "name" },
                { title: "左侧", dataIndex: "left", render: (value: string, row) => row.changed ? <Tag>{value}</Tag> : value },
                { title: "右侧", dataIndex: "right", render: (value: string, row) => row.changed ? <Tag>{value}</Tag> : value },
                { title: "右减左", dataIndex: "delta", className: "mono", render: (value: string) => value || "—" },
              ]} />
          </>
        )}
      </Card>}

      {selected && (
        <Card size="small" title="逐条明细">
          <div className="eval-toolbar">
            <Checkbox checked={onlyLow} onChange={(event) => setOnlyLow(event.target.checked)}>只看低分或失败</Checkbox>
            <InputNumber min={0} max={1} step={0.1} value={threshold} onChange={(value) => setThreshold(value ?? 0.6)} addonBefore="分数低于" aria-label="低分阈值" />
          </div>
          {visible.length === 0 ? <EmptyState icon="chart" title="没有符合筛选的样本" description="放宽阈值，或取消“只看低分或失败”。" action={<Button size="small" onClick={() => { setOnlyLow(false); setThreshold(0.6); }}>重置筛选</Button>} /> : (
            <Table<EvalResult> size="small" rowKey="caseId" pagination={false} dataSource={visible} scroll={{ x: 760 }}
              rowClassName={(row) => row.caseId === detail?.caseId ? "row-selected" : ""}
              onRow={(row) => ({ onClick: () => setDetailId(row.caseId) })}
              columns={[
                { title: "问题", dataIndex: "question", fixed: "left", width: 220, ellipsis: true, render: (question: string, result) => (
                  <Button type="link" size="small" className="eval-row-select" title={question} aria-pressed={result.caseId === detail?.caseId}
                    onClick={() => setDetailId(result.caseId)}><span className="clip">{question}</span></Button>
                ) },
                { title: "证据", key: "evidence", className: "mono", render: (_, row) => row.mappingFailed || row.sourceUnavailable ? "—" : `${row.evidenceHit}/${row.evidenceTotal}` },
                { title: "名次", dataIndex: "firstRelevantRank", className: "mono", render: (value: number | null) => value ?? "—" },
                { title: "忠实度", dataIndex: "faithfulness", className: "mono", render: (value: number | null) => decimal(value) },
                { title: "相关性", dataIndex: "relevance", className: "mono", render: (value: number | null) => decimal(value) },
                { title: "失败原因", dataIndex: "failure", render: (value: string | null) => value || "—" },
              ]} />
          )}
          {detail && (
            <div className="cause-detail">
              <div>{detail.question}</div>
              <div className="card-unit">
                检索 {detail.latencyMs} ms
                {detail.generationMs == null ? " · 未生成" : ` · 生成 ${detail.generationMs} ms`}
                {` · prompt token ${detail.promptTokens ?? "不可得"} · completion token ${detail.completionTokens ?? "不可得"}`}
                {detail.citation ? ` · ${CITATION[detail.citation] ?? detail.citation}` : ""}
              </div>
              {detail.failure && <div>失败原因：{detail.failure}</div>}
              {detail.judgeReason && <div className="card-unit">评审说明：{detail.judgeReason}</div>}
              {detail.answer && <div>回答：{detail.answer}</div>}
              {evidence.map((item, index) => (
                <div key={index} className="card-unit">期望片段：{item.documentTitle} {item.versionLabel} [{item.startOffset}, {item.endOffset}) {item.quote ? `「${item.quote}」` : "摘录已隐藏"}</div>
              ))}
              {(detail.retrieved ?? []).map((hit) => (
                <div key={hit.chunkId}>
                  <div className="card-unit">#{hit.rank} {hit.documentTitle} {hit.versionLabel} · {selected.rerankEnabled ? "融合分" : "向量分"} {hit.score.toFixed(3)} · {hit.overlapsEvidence ? "与期望片段相交" : "未相交"}</div>
                  <ChunkText text={hit.text} chunkStart={hit.startOffset} versionId={hit.versionId} spans={evidence} />
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      <details className="help-disclosure">
        <summary>指标定义</summary>
        <ul className="eval-definitions">{DEFINITIONS.map((line) => <li key={line}>{line}</li>)}</ul>
      </details>
    </>
  );
}
