import { useEffect, useRef, useState } from "react";
import { createRequestGate } from "../../api/requestGate";
import { ApiError, type ApiClient } from "../../api/client";
import { Card, Col, Row, Skeleton } from "antd";
import { ErrorState } from "../../components/StateViews";
import { overviewFromApi } from "./overviewMapper";
import { OverviewPage } from "./OverviewPage";
import type { OverviewData } from "./fixtures";

export function LiveOverview({ client, kbId, zone, onNewQuestion, onOpenDocuments, onOpenRecords }: {
  client: ApiClient;
  kbId: string;
  zone: string;
  onNewQuestion: () => void;
  onOpenDocuments?: () => void;
  onOpenRecords?: () => void;
}) {
  const [data, setData] = useState<OverviewData>();
  const [error, setError] = useState<ApiError>();
  const gate = useRef(createRequestGate());
  const load = () => {
    const g = gate.current.next();
    setError(undefined);
    client.overview(kbId).then((api) => { if (gate.current.isCurrent(g)) setData(overviewFromApi(api, zone, new Date())); },
      (e: unknown) => { if (gate.current.isCurrent(g)) setError(e instanceof ApiError ? e : new ApiError(0, "NETWORK", "请求失败")); });
  };
  useEffect(() => {
    setData(undefined);
    load();
  }, [client, kbId, zone]);
  if (error) return <div className="page"><ErrorState code={error.code} message={error.message} requestId={error.requestId} onRetry={load} /></div>;
  if (!data) return (
    <div className="page overview-page" aria-busy="true" aria-label="正在加载知识库总览">
      <div className="page-head"><Skeleton.Input active size="large" /></div>
      <div className="metric-strip">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="metric-cell"><Skeleton active paragraph={{ rows: 2 }} /></div>
        ))}
      </div>
      <Row gutter={[24, 24]}>
        <Col xs={24} xl={16}>
          <Card className="overview-trend" title="近 7 日问答量">
            <Skeleton.Node active style={{ width: "100%", height: 240 }} rootClassName="overview-loading-chart" />
          </Card>
        </Col>
        <Col xs={24} xl={8}><Card title="向量索引"><Skeleton active title={false} paragraph={{ rows: 6 }} /></Card></Col>
        {["最近入库文档", "最近问答"].map((title) => (
          <Col key={title} xs={24} xl={12}><Card title={title}><Skeleton active title={false} paragraph={{ rows: 4 }} /></Card></Col>
        ))}
      </Row>
    </div>
  );
  return <OverviewPage data={data} live onNewQuestion={onNewQuestion} {...(onOpenDocuments ? { onOpenDocuments } : {})} {...(onOpenRecords ? { onOpenRecords } : {})} />;
}
