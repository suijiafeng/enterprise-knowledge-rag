import { Button, Card, Skeleton, Space, Table, Tag, Typography } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";
import { useEffect, useMemo, useState } from "react";
import type { ApiError, DocumentInfo, EligibilityItem, EligibilityOutcome, VersionInfo } from "../../api/client";
import { ErrorState } from "../../components/StateViews";
import { formatInstant } from "../../format";

dayjs.extend(utc);

const OUTCOME_ORDER: Record<EligibilityOutcome, number> = {
  CONFLICT: 0,
  INDEX_NOT_READY: 1,
  NO_EVIDENCE: 2,
  ELIGIBLE: 3,
};

const OUTCOME_VIEW: Record<EligibilityOutcome, { label: string; detail: string }> = {
  ELIGIBLE: { label: "可检索", detail: "已发布 · 索引就绪" },
  CONFLICT: { label: "效力冲突", detail: "多版本冲突 · 已停用" },
  INDEX_NOT_READY: { label: "索引未就绪", detail: "索引未完成 · 不回退旧版" },
  NO_EVIDENCE: { label: "无生效版本", detail: "当前时点无生效版本" },
};

function OutcomeBadge({ outcome }: { outcome: EligibilityOutcome }) {
  if (outcome === "CONFLICT") return <Tag color="red" className="eligibility-tag-critical">{OUTCOME_VIEW[outcome].label}</Tag>;
  if (outcome === "INDEX_NOT_READY") return <Tag color="orange">{OUTCOME_VIEW[outcome].label}</Tag>;
  if (outcome === "NO_EVIDENCE") return <Tag>{OUTCOME_VIEW[outcome].label}</Tag>;
  return <span className="eligibility-tag-ok">{OUTCOME_VIEW[outcome].label}</span>;
}

/** 与 3 列效力明细表同构的首次加载骨架屏（文档 / 效力状态 / 生效版本 · 说明）。 */
function EligibilitySkeleton() {
  return (
    <div className="eligibility-skeleton" role="status" aria-label="正在检测知识库效力状态">
      <div className="eligibility-skeleton-grid">
        <div className="eligibility-skeleton-head">
          <span>文档</span>
          <span>效力状态</span>
          <span>生效版本 / 说明</span>
        </div>
        {[0, 1, 2].map((row) => (
          <div key={row} className="eligibility-skeleton-row">
            <Skeleton.Input active size="small" className="eligibility-sk-doc" />
            <Skeleton.Input active size="small" className="eligibility-sk-status" />
            <Skeleton.Input active size="small" className="eligibility-sk-detail" />
          </div>
        ))}
      </div>
    </div>
  );
}

function businessDate(instant: string | null, zone: string) {
  if (!instant) return undefined;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
}

function zoneParts(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: num("year"),
    month: num("month"),
    day: num("day"),
    hour: num("hour") % 24,
    minute: num("minute"),
    second: num("second"),
  };
}

/** 将 UTC ISO 时刻投影为业务时区墙钟对应的 DatePicker 值；用 UTC 模式构造，避免宿主机本地夏令时跳空改写小时。 */
export function instantToZonePickerValue(iso: string, zone: string): Dayjs {
  const p = zoneParts(new Date(iso), zone);
  return dayjs.utc(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
}

/**
 * 将 DatePicker 中按业务时区填写的墙钟值换算为精确 UTC ISO 字符串（...Z）。
 * 遵循 IANA / Java LocalDateTime.atZone 惯例：春调跳空（不存在的本地时刻）前移一个跳空步长至合法时刻，
 * 秋调重叠优先取较早偏移。
 */
export function zonePickerValueToIso(value: Dayjs, zone: string): string {
  const targetUtcMs = Date.UTC(value.year(), value.month(), value.date(), value.hour(), value.minute(), value.second());
  const wallAsUtcMs = (ms: number) => {
    const p = zoneParts(new Date(ms), zone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };
  const offsetAt = (ms: number) => wallAsUtcMs(ms) - ms;
  const g1 = targetUtcMs - offsetAt(targetUtcMs);
  const g2 = targetUtcMs - offsetAt(g1);
  if (wallAsUtcMs(g2) === targetUtcMs) {
    const earlier = targetUtcMs - offsetAt(g2 - 3_600_000);
    return new Date(wallAsUtcMs(earlier) === targetUtcMs ? Math.min(g2, earlier) : g2).toISOString();
  }
  const forward = Math.max(g1, g2);
  if (wallAsUtcMs(forward) > targetUtcMs) return new Date(forward).toISOString();
  const offsetBefore = Math.min(offsetAt(g2 - 3_600_000), offsetAt(g1 - 3_600_000));
  return new Date(targetUtcMs - offsetBefore).toISOString();
}

/** 阻断检索的异常项（冲突、未就绪）排在前面，便于快速定位无结果原因。 */
export function sortEligibility(items: EligibilityItem[]): EligibilityItem[] {
  return [...items].sort((a, b) => OUTCOME_ORDER[a.outcome] - OUTCOME_ORDER[b.outcome] || a.title.localeCompare(b.title, "zh-CN"));
}

/** 从文档列表中提取尚未到来的已发布生效切换点，供查询时点选择器一键预演未来版本。 */
export function upcomingEffectivePresets(docs: DocumentInfo[], zone: string, now = Date.now()): { label: string; value: Dayjs }[] {
  const byTime = new Map<number, { iso: string; first: string; count: number }>();
  for (const doc of docs) {
    if (doc.deletion) continue;
    for (const version of doc.versions) {
      if (version.withdrawn || version.superseded || !version.approved || !version.published) continue;
      const ms = Date.parse(version.effectiveFrom);
      if (Number.isNaN(ms) || ms <= now) continue;
      const existing = byTime.get(ms);
      if (existing) existing.count += 1;
      else byTime.set(ms, { iso: version.effectiveFrom, first: `${doc.title} ${version.versionLabel}`, count: 1 });
    }
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(0, 4)
    .map(([, group]) => ({
      label: group.count > 1
        ? `${group.first} 等 ${group.count} 项（${businessDate(group.iso, zone)}）`
        : `${group.first}（${businessDate(group.iso, zone)}）`,
      value: instantToZonePickerValue(group.iso, zone),
    }));
}

/** 展示服务端 `/eligibility` 返回的逐文档效力诊断，绝不在浏览器侧替代服务端判定。 */
export function EligibilityPanel({
  items,
  docs,
  at,
  zone,
  loading,
  error,
  autoExpandKey,
  onRefresh,
}: {
  items: EligibilityItem[] | undefined;
  docs: DocumentInfo[];
  at: string | null;
  zone: string;
  loading: boolean;
  error?: ApiError | undefined;
  autoExpandKey?: string | undefined;
  onRefresh: () => void;
}) {
  const sorted = useMemo(() => (items ? sortEligibility(items) : undefined), [items]);
  const counts = useMemo(() => {
    const out: Record<EligibilityOutcome, number> = { ELIGIBLE: 0, CONFLICT: 0, INDEX_NOT_READY: 0, NO_EVIDENCE: 0 };
    for (const item of items ?? []) out[item.outcome]++;
    return out;
  }, [items]);
  const hasBlocker = counts.CONFLICT > 0 || counts.INDEX_NOT_READY > 0;
  const [expanded, setExpanded] = useState(Boolean(autoExpandKey) || hasBlocker);

  useEffect(() => {
    if (hasBlocker) setExpanded(true);
  }, [hasBlocker]);

  useEffect(() => {
    if (autoExpandKey) setExpanded(true);
  }, [autoExpandKey]);

  const versionsById = useMemo(() => {
    const map = new Map<string, VersionInfo>();
    for (const doc of docs) {
      for (const v of doc.versions) map.set(v.id, v);
    }
    return map;
  }, [docs]);

  const timeLabel = at ? formatInstant(at, zone) : "当前时刻";

  return (
    <Card
      size="small"
      className="debug-card eligibility-card"
      title={
        <div className="eligibility-head">
          <span>知识库效力状态</span>
          <span className="trace-pill mono">{timeLabel}</span>
          {items && (
            <Space size={6} wrap>
              <span className="eligibility-ok-count">可检索 {counts.ELIGIBLE}</span>
              {counts.CONFLICT > 0 && <Tag color="red" className="eligibility-tag-critical">效力冲突 {counts.CONFLICT}</Tag>}
              {counts.INDEX_NOT_READY > 0 && <Tag color="orange">索引未就绪 {counts.INDEX_NOT_READY}</Tag>}
              {counts.NO_EVIDENCE > 0 && <Tag>无生效版本 {counts.NO_EVIDENCE}</Tag>}
            </Space>
          )}
        </div>
      }
      extra={
        <Space size={4}>
          {!error && <Button size="small" loading={loading} onClick={onRefresh}>重新检测效力</Button>}
          {items && items.length > 0 && (
            <Button size="small" type="text" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
              {expanded ? "收起效力明细" : "展开效力明细"}
            </Button>
          )}
        </Space>
      }
    >
      {error && (
        <ErrorState code={error.code} message={`效力状态读取失败：${error.message}`} requestId={error.requestId} onRetry={onRefresh} retryLabel="重新检测效力" />
      )}
      {!error && loading && !items && <EligibilitySkeleton />}
      {!error && items && items.length === 0 && (
        <Typography.Text type="secondary">当前知识库暂无可评估的文档版本</Typography.Text>
      )}
      {!error && sorted && sorted.length > 0 && expanded && (
        <Table<EligibilityItem>
          size="small"
          loading={loading}
          rowKey="documentId"
          pagination={false}
          dataSource={sorted}
          scroll={{ x: 560 }}
          columns={[
            { title: "文档", dataIndex: "title", width: 220, ellipsis: true, render: (title: string) => <span className="clip" title={title}>{title}</span> },
            {
              title: "效力状态",
              dataIndex: "outcome",
              width: 120,
              render: (outcome: EligibilityOutcome) => <OutcomeBadge outcome={outcome} />,
            },
            {
              title: "生效版本 / 说明",
              key: "detail",
              render: (_, row) => {
                if (row.outcome !== "ELIGIBLE") return <span className="card-unit">{OUTCOME_VIEW[row.outcome].detail}</span>;
                const version = row.versionId ? versionsById.get(row.versionId) : undefined;
                if (version) {
                  return (
                    <Space size={8} wrap>
                      <span className="mono">{version.versionLabel}</span>
                      <span className="card-unit">
                        {businessDate(version.effectiveFrom, zone)} → {businessDate(version.effectiveUntil, zone) ?? "长期"}
                      </span>
                    </Space>
                  );
                }
                return row.versionId ? <span className="mono">{row.versionId.slice(0, 8)}</span> : <span className="card-unit">{OUTCOME_VIEW.ELIGIBLE.detail}</span>;
              },
            },
          ]}
        />
      )}
    </Card>
  );
}
