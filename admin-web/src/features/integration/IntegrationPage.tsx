import { Button, Card, Col, Input, Row, Typography } from "antd";
import { useState } from "react";
import { EmptyState } from "../../components/StateViews";
import "./integration.css";

export function embedSnippet(kbId: string, themeColor: string) {
  return `import { ZhikuWidget } from "@zhiku/widget";

// getAccessToken 由宿主前端调用宿主自己的后端，后端再向知库换取 10 分钟挂件令牌。
<ZhikuWidget
  endpoint="https://<知库服务域名>/api/chat"
  knowledgeBaseId="${kbId}"
  getAccessToken={() => fetch("/host-api/zhiku-token").then((r) => r.json()).then((t) => t.token)}
  themeColor="${themeColor}"
  quickQuestions={["年假有几天?", "报销流程"]}
/>`;
}

export function tokenSnippet(kbId: string) {
  return `# 宿主后端：用当前员工的身份令牌换取挂件令牌（不要在浏览器里保存任何令牌）
POST /api/widget-tokens
Authorization: Bearer <员工身份令牌>
Content-Type: application/json

{"kbId":"${kbId}"}

# 返回 {"token": "...", "expiresAt": "..."}：10 分钟有效，仅限该知识库，只能提问和评价本人回答`;
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-block">
      <pre>{code}</pre>
      <Button size="small" onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => setCopied(false));
      }}>{copied ? "已复制" : "复制代码"}</Button>
    </div>
  );
}

/** 接入指南仅限真实存在的访问方式：短期 widget token。没有长期密钥。 */
export function IntegrationPage({ kbId, kbName }: { kbId: string | undefined; kbName: string | undefined }) {
  const [theme, setTheme] = useState("#2f5bd3");
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">API 与集成</Typography.Title>
        </div>
      </div>
      {!kbId ? (
        <EmptyState icon="chat" title="选择知识库后生成接入代码" description="登录后，将问答挂件接入内部系统" />
      ) : (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={14}>
            <Card size="small" className="debug-card" title={<>前端嵌入 · {kbName}</>}>
              <label className="integration-theme">
                <span>主题色</span>
                <Input size="small" className="theme-input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="主题色" title="主题色：#rgb 或 #rrggbb" placeholder="#2f5bd3" maxLength={7} />
              </label>
              <CodeBlock code={embedSnippet(kbId, theme)} />
            </Card>
            <Card size="small" className="debug-card" title="宿主后端换取挂件令牌">
              <CodeBlock code={tokenSnippet(kbId)} />
            </Card>
          </Col>
          <Col xs={24} xl={10}>
            <Card size="small" className="side-card" title="接入要求">
              <ul className="proposal-list">
                <li>宿主后端换取短期令牌，10 分钟有效</li>
                <li>仅限一个知识库，可提问与评价本人回答</li>
                <li>不提供长期 API Key；令牌不持久保存在浏览器</li>
              </ul>
            </Card>
            <Card size="small" className="side-card" title="跨域来源允许列表">
              <Typography.Paragraph>
                跨域接入时，在服务端 <code>ZHIKU_WIDGET_ORIGINS</code> 中填写宿主来源，以逗号分隔
              </Typography.Paragraph>
              <details className="help-disclosure">
                <summary>跨域范围</summary>
                <p>仅对问答与反馈接口生效，不携带 Cookie；未配置时不允许跨域</p>
              </details>
            </Card>
          </Col>
        </Row>
      )}
    </div>
  );
}
