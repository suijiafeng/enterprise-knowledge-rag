/**
 * 中性、虚构的示例轨迹，按当前双路召回和 RRF 配置构造。
 */
export type StageStatus = "success" | "failed" | "skipped" | "cancelled";
export type StageKey = "rewrite" | "vector" | "lexical" | "fusion" | "relevance" | "rerank" | "generation";
export type ScoreKey = "vector" | "lexical" | "fused" | "rerank";

export interface Stage {
  key: StageKey;
  name: string;
  status: StageStatus;
  elapsedMs: number | null;
  summary: string;
}

export interface Candidate {
  chunkId?: string;
  chunk: string;
  document: string;
  version: string;
  heading?: string | null;
  context?: string | null;
  startOffset?: number;
  endOffset?: number;
  text?: string;
  vector: number | null;
  lexical: number | null;
  fused: number | null;
  rerank: number | null;
  finalRank: number;
  usage: "cited" | "context" | "none";
}

export interface DebugTrace {
  traceId: string;
  question: string;
  knowledgeBase: string;
  scopeVersion: string;
  configVersion: string;
  stages: Stage[];
  candidates: Candidate[];
  params: { label: string; value: string }[];
}

const handbook = { document: "员工手册 v3.2.pdf", version: "v3.2" };

export const debugFixture: DebugTrace = {
  traceId: "sample-trace-0001",
  question: "年假最多可以休几天?",
  knowledgeBase: "员工公共制度库（示例）",
  scopeVersion: "授权版本 sample-7",
  configVersion: "配置 hybrid-sample",
  stages: [
    { key: "rewrite", name: "查询改写", status: "skipped", elapsedMs: null, summary: "未改写，保留原问题" },
    { key: "vector", name: "向量召回", status: "success", elapsedMs: 210, summary: "精确检索 · 6 条授权候选" },
    { key: "lexical", name: "词法召回", status: "success", elapsedMs: 18, summary: "字符二元组检索 · 命中 3 条授权片段" },
    { key: "fusion", name: "融合排序", status: "success", elapsedMs: 1, summary: "RRF（k = 60） · 合并为 6 条候选" },
    { key: "relevance", name: "相关性筛选", status: "success", elapsedMs: 1, summary: "保留 3 条满足证据门槛的候选" },
    { key: "rerank", name: "重排", status: "skipped", elapsedMs: null, summary: "当前示例配置关闭重排" },
    { key: "generation", name: "上下文与生成", status: "success", elapsedMs: 1360, summary: "3 块入上下文 · 2 处引用" },
  ],
  candidates: [
    { chunkId: "sample-c-1", chunk: "#002", ...handbook, heading: "年假额度", context: "员工手册 v3.2.pdf › 年假额度", startOffset: 120, endOffset: 204, text: "正式员工按累计工龄享有法定年休假：满 1 年不满 10 年为 5 天，满 10 年不满 20 年为 10 天，满 20 年以上为 15 天。", vector: 0.87, lexical: 0.91, fused: 1 / 61 + 1 / 61, rerank: null, finalRank: 1, usage: "cited" },
    { chunkId: "sample-c-2", chunk: "#003", ...handbook, heading: "年假申请", context: "员工手册 v3.2.pdf › 年假申请", startOffset: 205, endOffset: 268, text: "年休假原则上需提前 3 个工作日在考勤系统提交审批，跨年结转按年度公告执行。", vector: 0.81, lexical: 0.8, fused: 1 / 62 + 1 / 62, rerank: null, finalRank: 2, usage: "cited" },
    { chunkId: "sample-c-3", chunk: "#004", document: "考勤制度.txt", version: "v1", heading: "请假流程", context: "考勤制度.txt › 请假流程", startOffset: 40, endOffset: 98, text: "连续休假超过 5 个工作日需由部门负责人审批并做好工作交接。", vector: 0.76, lexical: 0.66, fused: 1 / 63 + 1 / 63, rerank: null, finalRank: 3, usage: "context" },
    { chunkId: "sample-c-4", chunk: "#017", document: "报销流程说明.md", version: "v2", heading: "差旅补贴", context: "报销流程说明.md › 差旅补贴", startOffset: 620, endOffset: 682, text: "公出期间按出差天数发放伙食补贴，休假期间不计入补贴天数。", vector: 0.69, lexical: null, fused: 1 / 64, rerank: null, finalRank: 4, usage: "none" },
    { chunkId: "sample-c-5", chunk: "#031", document: "IT 安全规范.docx", version: "v1", heading: "账号停用", context: "IT 安全规范.docx › 账号停用", startOffset: 910, endOffset: 966, text: "长期休假超过 30 天时需提前向 IT 报备以保持远程接入权限有效。", vector: 0.62, lexical: null, fused: 1 / 65, rerank: null, finalRank: 5, usage: "none" },
    { chunkId: "sample-c-6", chunk: "#045", document: "差旅标准 v2.md", version: "v2", heading: "审批要求", context: "差旅标准 v2.md › 审批要求", startOffset: 1120, endOffset: 1175, text: "因公出行前须完成行程单审批，临时变更应补充说明。", vector: 0.58, lexical: null, fused: 1 / 66, rerank: null, finalRank: 6, usage: "none" },
  ],
  params: [
    { label: "检索方式", value: "授权范围内的精确向量检索与字符二元组词法召回" },
    { label: "Embedding 模型 / 维度", value: "待确认（ADR-002）" },
    { label: "融合", value: "RRF（k = 60）" },
    { label: "重排", value: "可选 · 当前示例配置关闭" },
    { label: "最低证据门槛", value: "待校准；相似度不等于回答可信度" },
    { label: "切块策略", value: "示例按 Markdown 章节切分" },
  ],
};
