import { Alert, Button, Input, Space, Typography } from "antd";
import { useEffect, useState } from "react";
import type { ApiClient, ChunkView } from "../../api/client";
import { EmptyState } from "../../components/StateViews";
import { fromServer, mergeChunks, splitChunk, toDrafts, type EditableChunk } from "./chunkEdit";

export function ChunkEditor({ client, kbId, documentId, versionId, title, onSaved }: {
  client: ApiClient;
  kbId: string;
  documentId: string;
  versionId: string;
  title: string;
  onSaved: () => void;
}) {
  const [chunks, setChunks] = useState<EditableChunk[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    setChunks(undefined);
    setError(undefined);
    client.chunks(kbId, documentId, versionId).then((rows) => {
      if (alive) setChunks(fromServer(rows));
    }).catch(() => {
      if (alive) setError("切块读取失败");
    });
    return () => { alive = false; };
  }, [client, kbId, documentId, versionId, retry]);

  const split = (chunk: EditableChunk) => {
    const parts = splitChunk(chunk, Math.floor(chunk.text.length / 2));
    if (!parts) {
      setError("这块太短，无法拆分");
      return;
    }
    setError(undefined);
    setChunks((rows) => rows?.flatMap((row) => row.key === chunk.key ? parts : [row]));
  };
  const merge = (index: number) => {
    if (!chunks || index >= chunks.length - 1) return;
    setError(undefined);
    const next = [...chunks];
    const [left, right] = [next[index]!, next[index + 1]!];
    next.splice(index, 2, mergeChunks(left, right));
    setChunks(next);
  };
  const remove = (chunk: EditableChunk) => {
    if (!chunks || chunks.length <= 1) {
      setError("至少保留一块");
      return;
    }
    const remaining = chunks.filter(row => row.key !== chunk.key);
    const covered = new Uint8Array(chunk.text.length);
    for (const row of remaining) {
      const start = Math.max(0, row.startOffset - chunk.startOffset);
      const end = Math.min(covered.length, row.endOffset - chunk.startOffset);
      if (end > start) covered.fill(1, start, end);
    }
    if (covered.some((value, i) => !value && chunk.text.charAt(i).trim())) {
      setError("删除后会遗漏原文，请合并切块或上传新版本。");
      return;
    }
    setError(undefined);
    setChunks(remaining);
  };
  const save = async () => {
    if (!chunks || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const saved: ChunkView[] = await client.saveChunks(kbId, documentId, versionId, toDrafts(chunks));
      setChunks(fromServer(saved));
      onSaved();
    } catch {
      setError("保存失败。请检查切块是否与原文一致，或稍后重试。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="chunk-editor" aria-label={title} aria-busy={busy}>
      <Typography.Text type="secondary" className="chunk-sub">可拆分、合并或删除重复片段。修改正文请上传新版本。</Typography.Text>
      {error && <Alert type="error" showIcon title={error} className="modal-alert"
        action={!chunks ? <Button size="small" onClick={() => setRetry(value => value + 1)}>重试</Button> : undefined} />}
      {!chunks && !error && <EmptyState icon="doc" title="正在读取切块" description="只显示这个版本已经入库的切块。" />}
      {chunks?.length === 0 && <EmptyState icon="doc" title="还没有切块" description="上传内容并完成索引后才能编辑。" />}
      {chunks?.map((chunk, index) => (
        <div key={chunk.key} className="chunk">
          <div className="chunk-head">
            <span className="chunk-seq">#{String(index).padStart(3, "0")}</span>
            <span className="chunk-tokens">[{chunk.startOffset}, {chunk.endOffset})</span>
          </div>
          <Input.TextArea rows={3} value={chunk.text} readOnly disabled={busy} aria-label={`切块 ${index + 1}`} />
          <Space wrap size={4} className="chunk-foot">
            <Button size="small" disabled={busy} onClick={() => split(chunk)}>拆分</Button>
            <Button size="small" disabled={busy || index === chunks.length - 1} onClick={() => merge(index)}>与下一块合并</Button>
            <Button size="small" danger disabled={busy} onClick={() => remove(chunk)}>删除</Button>
          </Space>
        </div>
      ))}
      {chunks && chunks.length > 0 && (
        <div className="sticky-foot">
          <Button type="primary" loading={busy} onClick={() => void save()}>保存并更新检索</Button>
        </div>
      )}
    </section>
  );
}
