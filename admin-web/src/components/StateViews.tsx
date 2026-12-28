import { Alert, Button, Skeleton } from "antd";
import type { ReactNode } from "react";

/** 共用的页内状态。重试即重复用户自己的操作；没有“升级”路径。 */
const MARKS = {
  doc: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M8 13h8M8 17h5",
  chat: "M7 18l-3 3V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-3.5-3.5",
  chart: "M4 19V5M4 19h16M8 16v-5M12 16V8M16 16v-3",
} as const;

export function EmptyState({ icon, title, description, action }: {
  icon: keyof typeof MARKS;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <svg className="empty-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={MARKS[icon]} />
      </svg>
      <div className="empty-title">{title}</div>
      <div className="empty-desc">{description}</div>
      {action}
    </div>
  );
}

export function LoadingList({ rows = 4 }: { rows?: number }) {
  return <Skeleton active title={false} paragraph={{ rows }} />;
}

export function errorTitle(code: string) {
  if (code === "DEPENDENCY_UNAVAILABLE" || code === "MODEL_UNAVAILABLE" || code === "HTTP_503") return "依赖服务暂不可用";
  if (code === "RATE_LIMITED" || code === "HTTP_429") return "请求过多";
  if (code === "FORBIDDEN" || code === "ACCESS_REVOKED") return "没有访问权限";
  if (code === "UNAUTHENTICATED") return "登录已失效";
  if (code === "NO_EVIDENCE") return "知识库中没有足够依据";
  if (code === "SOURCE_UNAVAILABLE") return "来源已变更";
  if (code === "SENSITIVE_INPUT") return "问题含个人敏感信息";
  if (code === "ANSWER_TOO_LONG") return "回答超出长度上限";
  if (code === "CITATION_INVALID") return "引用无法核对";
  if (code === "ALREADY_EXISTS") return "已存在同名或同标签的对象";
  if (code === "FEEDBACK_VERSION_CONFLICT") return "反馈已被修改，请重新加载";
  if (code === "CONVERSATION_TOO_LONG") return "会话轮次已达上限";
  if (code === "NETWORK" || code === "STREAM_INCOMPLETE") return "连接中断";
  return "请求失败";
}

export function ErrorState({ code, message, requestId, onRetry, retryLabel = "重试" }: {
  code: string;
  message: string;
  requestId?: string | undefined;
  onRetry?: (() => void) | undefined;
  retryLabel?: string | undefined;
}) {
  const transient = ["DEPENDENCY_UNAVAILABLE", "MODEL_UNAVAILABLE", "HTTP_503", "RATE_LIMITED", "HTTP_429", "NETWORK", "STREAM_INCOMPLETE"].includes(code);
  return (
    <Alert
      type={transient ? "warning" : "error"}
      showIcon
      title={errorTitle(code)}
      description={<div className="error-copy">{message}
        <details className="help-disclosure">
          <summary>错误详情</summary>
          <div className="mono">{code}</div>
          {requestId && <div className="card-unit">请求编号 {requestId}</div>}
        </details>
      </div>}
      action={onRetry ? <Button size="small" onClick={onRetry}>{retryLabel}</Button> : undefined}
    />
  );
}
