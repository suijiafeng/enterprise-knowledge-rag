import { Button, Card, DatePicker, Input, InputNumber, Select, Table, Typography } from "antd";
import type { Dayjs } from "dayjs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRequestGate } from "../../api/requestGate";
import { ApiError, type ApiClient, type ConfigOverview, type DocumentInfo, type EligibilityItem, type TraceResult } from "../../api/client";
import { useNotice } from "../../notice";
import { EmptyState } from "../../components/StateViews";
import { compareRuns, configLabel, runLabel } from "./compare";
import { EligibilityPanel, instantToZonePickerValue, upcomingEffectivePresets, zonePickerValueToIso } from "./EligibilityPanel";
import { traceFromResult } from "./liveTrace";
import { RetrievalDebugPage } from "./RetrievalDebugPage";
import "./debug.css";

const CUSTOM = "custom";
const failure = (e: unknown) => (e instanceof ApiError ? `${e.message}（${e.code}${e.requestId ? ` · ${e.requestId}` : ""}）` : "请求失败");

/** 版本选项：部署默认值与已发布过的版本；没有配置权限时只能自定义 K。 */
function versionOptions(config: ConfigOverview | undefined) {
  const versions = (config?.history ?? []).map((h) => h.version).filter((v): v is number => v !== null);
  return [{ value: CUSTOM, label: "自定义 K" }, { value: "0", label: configLabel(0) },
    ...versions.map((v) => ({ value: String(v), label: `${configLabel(v)}${config?.published?.version === v ? "（生效中）" : ""}` }))];
}

/**
 * 针对单个问题执行真实的授权检索；不调用模型，不保存问题和正文。
 * 可按指定查询时点与配置版本再运行，查看服务端逐文档效力状态并与上一次运行对比；再运行不改变或发布配置。
 */
export function LiveDebug(props: {
  client: ApiClient;
  kbId: string;
  kbName: string;
  businessTimeZone?: string | undefined;
}) {
  const [query, setQuery] = useState("");
  // 按 kbId 隔离工作区实例：切换知识库时旧库结果、查询时点与效力展开态立即卸载，不会在首帧泄漏到新库。
  return <LiveDebugWorkspace key={props.kbId} {...props} query={query} onQueryChange={setQuery} />;
}

function LiveDebugWorkspace({ client, kbId, kbName, businessTimeZone, query, onQueryChange }: {
  client: ApiClient;
  kbId: string;
  kbName: string;
  businessTimeZone?: string | undefined;
  query: string;
  onQueryChange: (next: string) => void;
}) {
  const zone = businessTimeZone ?? "Asia/Shanghai";
  const [k, setK] = useState("8");
  const [version, setVersion] = useState(CUSTOM);
  const [queryAt, setQueryAt] = useState<Dayjs | null>(null);
  const [config, setConfig] = useState<ConfigOverview>();
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [eligibility, setEligibility] = useState<EligibilityItem[]>();
  const [eligibilityAt, setEligibilityAt] = useState<string | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [eligibilityError, setEligibilityError] = useState<ApiError>();
  const [result, setResult] = useState<TraceResult>();
  const [baseline, setBaseline] = useState<TraceResult>();
  const notice = useNotice();
  const [busy, setBusy] = useState(false);

  const runGate = useRef(createRequestGate());
  const configGate = useRef(createRequestGate());
  const docsGate = useRef(createRequestGate());
  const eligibilityGate = useRef(createRequestGate());
  const selectedAtRef = useRef<string | undefined>(undefined);

  const hasEligibility = typeof client.eligibility === "function";

  const loadEligibility = useCallback(async (atIso?: string) => {
    if (typeof client.eligibility !== "function") return;
    const g = eligibilityGate.current.next();
    setEligibilityLoading(true);
    try {
      const rows = await client.eligibility(kbId, atIso);
      if (!eligibilityGate.current.isCurrent(g)) return;
      setEligibility(rows);
      setEligibilityAt(atIso ?? null);
      setEligibilityError(undefined);
    } catch (e) {
      if (!eligibilityGate.current.isCurrent(g)) return;
      setEligibility(undefined);
      setEligibilityAt(atIso ?? null);
      setEligibilityError(e instanceof ApiError ? e : new ApiError(0, "NETWORK", "请求失败"));
    } finally {
      if (eligibilityGate.current.isCurrent(g)) setEligibilityLoading(false);
    }
  }, [client, kbId]);

  const loadDocuments = useCallback(() => {
    if (typeof client.documents !== "function") return;
    const g = docsGate.current.next();
    client.documents(kbId).then((list) => { if (docsGate.current.isCurrent(g)) setDocs(list); }, () => undefined);
  }, [client, kbId]);

  // 挂载或 client 变化时拉取配置、文档与当前效力快照；卸载时作废未完成请求，防止迟到响应落到旧句柄。
  useEffect(() => {
    const runG = runGate.current;
    const configG = configGate.current;
    const docsG = docsGate.current;
    const eligibilityG = eligibilityGate.current;
    runG.invalidate();
    configG.invalidate();
    docsG.invalidate();
    eligibilityG.invalidate();
    selectedAtRef.current = undefined;
    setResult(undefined);
    setBaseline(undefined);
    setBusy(false);
    setVersion(CUSTOM);
    setQueryAt(null);
    setConfig(undefined);
    setDocs([]);
    setEligibility(undefined);
    setEligibilityAt(null);
    setEligibilityError(undefined);
    const cg = configG.next();
    client.config(kbId).then((o) => { if (configG.isCurrent(cg)) setConfig(o); }, () => undefined);
    loadDocuments();
    void loadEligibility(undefined);
    return () => {
      runG.invalidate();
      configG.invalidate();
      docsG.invalidate();
      eligibilityG.invalidate();
    };
  }, [client, kbId, loadDocuments, loadEligibility]);

  const onQueryAtChange = (next: Dayjs | null) => {
    const nextIso = next ? zonePickerValueToIso(next, zone) : undefined;
    selectedAtRef.current = nextIso;
    setQueryAt(nextIso ? instantToZonePickerValue(nextIso, zone) : null);
    void loadEligibility(nextIso);
  };

  const refreshEligibility = () => {
    loadDocuments();
    void loadEligibility(selectedAtRef.current);
  };

  const run = async () => {
    if (busy || !query.trim()) return;
    const g = runGate.current.next();
    const atIso = selectedAtRef.current;
    const parsedK = k === "" ? undefined : Number(k);
    setBusy(true);
    try {
      const next = version === CUSTOM
        ? await client.retrievalDebug(kbId, query.trim(), parsedK, undefined, atIso)
        : await client.retrievalDebug(kbId, query.trim(), undefined, Number(version), atIso);
      if (!runGate.current.isCurrent(g)) return;
      // 同一问题的上一次运行作为基线；问题变了就不再对比。
      setBaseline(result && result.question === next.question ? result : undefined);
      setResult(next);
      // 仅当查询时点未被用户切走，才把效力快照对齐到本次检索时刻。
      if (selectedAtRef.current === atIso) {
        void loadEligibility(atIso ?? next.at);
      }
    } catch (e) {
      if (runGate.current.isCurrent(g)) notice.error(`检索失败：${failure(e)}`, 5);
    } finally {
      if (runGate.current.isCurrent(g)) setBusy(false);
    }
  };

  const timePresets = useMemo(() => upcomingEffectivePresets(docs, zone), [docs, zone]);

  const trace = result && traceFromResult(result, kbName, "按当前授权实时计算", zone);
  const rows = result && baseline ? compareRuns(baseline, result) : undefined;
  const compareTimes = Boolean(baseline && result && baseline.at !== result.at);
  return (
    <div className="page">
      <div className="page-head">
        <Typography.Title level={3} className="page-title">检索调试</Typography.Title>
      </div>
      <Card size="small" className="debug-card debug-query">
        <div className="debug-query-row">
          <Input className="debug-input" placeholder="输入要调试的问题" value={query} onChange={(e) => onQueryChange(e.target.value)}
            onPressEnter={() => { if (!busy && query.trim()) void run(); }} aria-label="调试问题" maxLength={2000} />
          <Select className="debug-version" value={version} onChange={setVersion} options={versionOptions(config)} aria-label="检索配置" />
          {version === CUSTOM && (
            <InputNumber className="debug-k" min={1} max={30} precision={0} value={k === "" ? null : Number(k)} onChange={(v) => setK(v === null ? "" : String(v))} aria-label="召回数量 K" prefix="K" />
          )}
          <DatePicker
            className="debug-time"
            classNames={{ popup: { root: "debug-time-popup" } }}
            showTime={{ format: "HH:mm" }}
            showNow={false}
            format="YYYY-MM-DD HH:mm"
            placeholder={`当前时刻（${zone}）`}
            title={`按业务时区 ${zone} 选择查询时点`}
            aria-label="查询时点"
            value={queryAt}
            {...(timePresets.length > 0 ? { presets: timePresets } : {})}
            onChange={onQueryAtChange}
          />
          <Button type="primary" loading={busy} disabled={!query.trim()} onClick={() => void run()}>{result ? "重新运行检索" : "运行检索"}</Button>
        </div>
      </Card>
      {hasEligibility && (
        <EligibilityPanel
          items={eligibility}
          docs={docs}
          at={eligibilityAt}
          zone={zone}
          loading={eligibilityLoading}
          error={eligibilityError}
          autoExpandKey={result && result.candidates.length === 0 ? result.traceId : undefined}
          onRefresh={refreshEligibility}
        />
      )}
      {rows && rows.length > 0 && baseline && result && (
        <Card size="small" className="debug-card"
          title={<>对比 · 基线 {runLabel(baseline, compareTimes, zone)} vs 本次 {runLabel(result, compareTimes, zone)}
            <span className="card-unit"> 只比较检索候选，不代表回答质量</span></>}>
          <Table size="small" pagination={false} rowKey="chunkId" dataSource={rows} scroll={{ x: 560 }}
            columns={[
              { title: "切块", render: (_, r) => <>{r.title} <span className="card-unit">{r.versionLabel} · #{String(r.seq).padStart(3, "0")}</span></> },
              { title: "基线排名", dataIndex: "baselineRank", className: "mono", render: (n: number | null) => (n === null ? "—" : `#${n}`) },
              { title: "本次排名", dataIndex: "rerunRank", className: "mono", render: (n: number | null) => (n === null ? "—" : `#${n}`) },
              { title: "变化", render: (_, r) => r.baselineRank === null ? <span className="compare-change compare-change-added">新增</span> : r.rerunRank === null ? <span className="compare-change compare-change-dropped">落选</span>
                : r.baselineRank === r.rerunRank ? "—" : <span className={`compare-change ${r.baselineRank > r.rerunRank ? "compare-change-up" : ""}`}>{r.baselineRank > r.rerunRank ? "上升" : "下降"}</span> },
            ]} />
        </Card>
      )}
      {trace && trace.candidates.length === 0 && (
        <div className="debug-card"><EmptyState icon="search" title="无检索结果" description="没有符合授权与效力的切块：请结合上方知识库效力状态核查版本发布、有效期与索引状态。" /></div>
      )}
      {trace ? <RetrievalDebugPage trace={trace} live embedded /> : <div className="debug-card"><EmptyState icon="search" title="还没有运行检索" description="输入问题，查看检索阶段、候选得分与切块原文" /></div>}
    </div>
  );
}
