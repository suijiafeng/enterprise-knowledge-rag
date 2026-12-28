import { Alert, Card, Col, Row, Tag, Typography } from "antd";
import type { ReactNode } from "react";
import type { ApiClient, Status } from "../../api/client";
import { LiveConfig } from "./LiveConfig";
import "./settings.css";

function retrievalLabel(method: string) {
  switch (method) {
    case "hybrid": return "向量与关键词混合检索";
    case "vector": return "向量检索";
    case "exact-vector": return "精确向量检索";
    default: return method;
  }
}

function Row2({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="param-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** 已连接并选中知识库时在上方提供该库的配置流程；下方是部署配置的只读视图（GET /api/status）。 */
export function SettingsPage({ status, error, live }: { status: Status | undefined; error: string | undefined; live?: { client: ApiClient; kbId: string } }) {
  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">系统设置</Typography.Title>
        </div>
      </div>
      {error && <Alert type="error" showIcon className="scaffold-alert" title="无法读取服务状态" description={`请检查网络和服务连接（${error}）。`} />}
      {live && <LiveConfig client={live.client} kbId={live.kbId} />}
      {status && (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={12}>
            <Card size="small" className="debug-card" title="模型配置" extra={<span className="card-unit">部署配置 · 只读</span>}>
              <dl className="param-grid">
                <Row2 label="对话模型" value={status.chatModel ?? <Tag>未配置</Tag>} />
                <Row2 label="Embedding 模型" value={status.embeddingModel ?? <><Tag color="orange">未配置</Tag><span className="settings-model-note">文档无法建立检索索引</span></>} />
              </dl>
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card size="small" className="debug-card" title="运行参数" extra={<span className="card-unit">只读</span>}>
              <dl className="param-grid">
                <Row2 label="允许格式" value={status.uploadFormats.join(" / ")} />
                <Row2 label="单文件上限" value={`${Math.round(status.maxUploadBytes / 1024 / 1024)} MB`} />
                <Row2 label="运行环境" value={status.stage === "production" ? "生产环境" : status.stage === "development" ? "开发环境" : status.stage} />
                <Row2 label="检索方式" value={retrievalLabel(status.retrieval)} />
                <Row2 label="业务时区" value={status.businessTimeZone} />
              </dl>
            </Card>
          </Col>
          <Col xs={24}>
            <details className="help-disclosure">
              <summary>配置生效规则</summary>
              <ul className="proposal-list">
                <li>知识库配置先保存候选，验证后发布；仅影响新问答，进行中的请求保持原配置</li>
                <li>Embedding 模型、维度与切块参数修改涉及重建索引；对话模型参数影响新请求，本页只读</li>
              </ul>
            </details>
          </Col>
        </Row>
      )}
    </div>
  );
}
