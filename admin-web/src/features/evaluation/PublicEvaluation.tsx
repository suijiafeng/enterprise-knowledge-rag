import { Card, Table, Tag, Typography } from "antd";
import type { EvalRun } from "../../api/client";
import { MetricStrip } from "../../components/MetricStrip";
import { metricCards } from "./LiveEvaluation";
import { DEFINITIONS, decimal, metricRows, parameterRows, ratioText } from "./evaluationPanelUtils";
import "./evaluation.css";

export interface ExampleSnapshot {
  example: true;
  notice: string;
  runs: EvalRun[];
}

/** 未登录时只展示随仓库发布的示例快照，没有运行、导入或知识库数据。 */
export function PublicEvaluation({ snapshot }: { snapshot: ExampleSnapshot }) {
  const selected = snapshot.runs[0];
  const compared = snapshot.runs[1];
  return (
    <div className="page evaluation-page">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">评测中心</Typography.Title>
          <Typography.Text type="secondary" className="page-sub">虚构示例 · 不是企业知识库数据</Typography.Text>
        </div>
        <Tag>只读示例</Tag>
      </div>
      {snapshot.runs.length === 0 && <Card>暂无示例运行</Card>}
      {selected && (
        <>
          <Typography.Text type="secondary" className="page-sub">
            K {selected.k} · {selected.rerankEnabled ? `重排前 ${selected.rerankPool ?? "—"} 条` : "未重排"}
            {selected.judge ? ` · 评审 ${selected.judge}` : ""} · 模型 {selected.chatModel ?? selected.model ?? "—"}
          </Typography.Text>
          <MetricStrip items={metricCards(selected.summary, selected.k).map((card) => ({ title: card.title, value: card.value, note: card.sub, trend: "flat" as const }))} />
          <Card size="small" className="side-card" title="示例运行列表">
            <Table<EvalRun> size="small" rowKey="id" pagination={false} dataSource={snapshot.runs} scroll={{ x: 640 }}
              columns={[
                { title: "K", dataIndex: "k" },
                { title: "重排", key: "rerank", render: (_, run) => run.rerankEnabled ? `前 ${run.rerankPool}` : "关闭" },
                { title: "Hit", key: "hit", render: (_, run) => ratioText(run.summary.hit.num, run.summary.hit.den) },
                { title: "MRR", key: "mrr", render: (_, run) => decimal(run.summary.mrr) },
                { title: "忠实度", key: "faith", render: (_, run) => decimal(run.summary.faithfulness) },
              ]} />
          </Card>
        </>
      )}
      {selected && compared && (
        <Card size="small" className="side-card" title="示例对比">
          <Table size="small" pagination={false} rowKey="key" scroll={{ x: 560 }} dataSource={[...parameterRows(selected, compared), ...metricRows(selected, compared)]}
            columns={[
              { title: "项目", dataIndex: "name" },
              { title: "较新一次", dataIndex: "left" },
              { title: "另一次", dataIndex: "right" },
              { title: "差", dataIndex: "delta", render: (value: string) => value || "—" },
            ]} />
        </Card>
      )}
      <details className="help-disclosure">
        <summary>示例数据说明</summary>
        <p>{snapshot.notice}</p>
      </details>
      <details className="help-disclosure">
        <summary>指标定义</summary>
        <ul className="eval-definitions">{DEFINITIONS.map((line) => <li key={line}>{line}</li>)}</ul>
      </details>
    </div>
  );
}
