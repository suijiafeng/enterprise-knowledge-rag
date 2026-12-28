import { Alert, Checkbox, DatePicker, Form, Input, Modal, Select, Upload } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useRef, useState } from "react";
import { newRequestId } from "../../api/chatStream";
import { ApiError, type ApiClient, type DocumentInfo } from "../../api/client";

const NEW = "__new__";
export const ACCEPT = ".md,.markdown,.txt,.pdf,.docx";

export interface UploadValues {
  target: string;
  title?: string;
  versionLabel: string;
  effectiveFrom: Dayjs;
  effectiveUntil?: Dayjs | null;
  publish: boolean;
}

/** 文件名去掉扩展名，作为新文档的默认标题。 */
export const titleFromFile = (name: string) => name.replace(/\.(md|markdown|txt|pdf|docx)$/i, "").trim().slice(0, 200);

/** 已有文档的下一个版本号：v{n+1}。 */
export const nextVersionLabel = (doc: DocumentInfo | undefined) => `v${(doc?.versions.length ?? 0) + 1}`;

const failure = (e: unknown) => (e instanceof ApiError ? `${e.message}（${e.code}${e.requestId ? ` · ${e.requestId}` : ""}）` : "请求失败");

/**
 * 上传文档：一步完成「新建文档（或选已有文档）→ 新建版本 → 上传内容 →（可选）发布」。
 * 部署不要求审批时（默认）发布即由发布人批准；要求审批时只上传，等有权限的人批准后再发布。
 * 页脚按钮在右下角，关闭图标在右上角；失败时停在弹窗内说明是哪一步失败。
 */
export function UploadDocumentModal({ open, client, kbId, docs, presetDocId, requireApproval = false, onClose, onUploaded }: {
  open: boolean;
  requireApproval?: boolean;
  client: ApiClient;
  kbId: string;
  docs: DocumentInfo[];
  presetDocId?: string | undefined;
  onClose: () => void;
  onUploaded: (title: string, published: boolean) => void;
}) {
  const [form] = Form.useForm<UploadValues>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string>();
  const progress = useRef<{
    key: string;
    requestId: string;
    docId?: string;
    version?: { key: string; requestId: string; id?: string; uploaded?: File };
  }>(undefined);
  const target = Form.useWatch("target", form);
  const selectable = docs.filter((d) => !d.deletion);

  const preset = selectable.find((d) => d.id === presetDocId);
  useEffect(() => {
    if (!open) return;
    progress.current = undefined;
    setFile(undefined);
    setError(undefined);
    form.resetFields();
    form.setFieldsValue({ target: preset?.id ?? NEW, title: "", versionLabel: nextVersionLabel(preset), effectiveFrom: dayjs(), effectiveUntil: null, publish: true });
  }, [form, open, presetDocId, kbId]);

  const submit = async () => {
    if (submitting.current) return;
    if (!file) {
      setError("请选择要上传的文件");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    let step = "新建文档";
    try {
      const values = await form.validateFields().catch(() => undefined);
      if (!values) return;
      const existing = selectable.find((d) => d.id === values.target);
      if (values.target !== NEW && !existing) {
        setError("所选文档已不可用，请重新选择");
        return;
      }
      const title = existing?.title ?? (values.title?.trim() || titleFromFile(file.name));
      const key = JSON.stringify([kbId, values.target, title]);
      if (progress.current?.key !== key) {
        // 先保留请求号，服务端已提交但响应丢失时仍能查回同一条记录。
        progress.current = { key, requestId: newRequestId() };
      }
      const doc = progress.current;
      doc.docId ??= existing?.id ?? (await client.createDocument(kbId, title, doc.requestId)).id;
      const { docId } = doc;
      step = "新建版本";
      const from = values.effectiveFrom.format("YYYY-MM-DD");
      const until = values.effectiveUntil ? values.effectiveUntil.format("YYYY-MM-DD") : undefined;
      const params = { versionLabel: values.versionLabel.trim(), effectiveFrom: from, ...(until ? { effectiveUntil: until } : {}) };
      const versionKey = JSON.stringify(params);
      if (doc.version?.key !== versionKey) {
        doc.version = { key: versionKey, requestId: newRequestId() };
      }
      const version = doc.version;
      version.id ??= (await client.createVersion(kbId, docId, params, version.requestId)).id;
      step = "上传内容";
      if (!version.uploaded) {
        await client.upload(kbId, docId, version.id, file, version.requestId);
        version.uploaded = file;
      } else if (version.uploaded !== file) {
        setError("该版本已有文件，请更换版本号再上传新文件");
        return;
      }
      const publish = !requireApproval && values.publish !== false;
      if (publish) {
        step = "发布";
        await client.transition(kbId, docId, version.id, "publish", version.requestId);
      }
      onUploaded(title, publish);
    } catch (e) {
      setError(`${step}失败：${failure(e)}`);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const publish = Form.useWatch("publish", form) ?? true;
  return (
    <Modal className="documents-upload-modal" open={open} title="上传文档" okText={busy ? "上传中" : publish && !requireApproval ? "上传并发布" : "上传"} cancelText="取消" onOk={() => void submit()} onCancel={() => { if (!busy) onClose(); }}
      confirmLoading={busy} okButtonProps={{ disabled: busy || !file }} cancelButtonProps={{ disabled: busy }}
      closable={{ disabled: busy }} mask={{ closable: !busy }} keyboard={!busy} destroyOnHidden width={520}>
      {error && <Alert type="error" showIcon title={error} className="modal-alert" />}
      <Form form={form} disabled={busy} aria-busy={busy} layout="vertical" requiredMark={false} className="upload-form"
        initialValues={{ target: preset?.id ?? NEW, title: "", versionLabel: nextVersionLabel(preset), effectiveFrom: dayjs(), effectiveUntil: null, publish: true }}>
        <Form.Item label="文件" required>
          <Upload.Dragger accept={ACCEPT} maxCount={1} multiple={false} disabled={busy}
            fileList={file ? [{ uid: "file", name: file.name, status: "done", size: file.size }] : []}
            beforeUpload={(f) => {
              setFile(f);
              if (!form.getFieldValue("title")) form.setFieldValue("title", titleFromFile(f.name));
              return false;
            }}
            onRemove={() => { setFile(undefined); return true; }}>
            <p className="upload-hint-main">点击或拖入文件</p>
            <p className="upload-hint">.md / .txt（UTF-8）· .pdf（需有文字层）· .docx</p>
          </Upload.Dragger>
        </Form.Item>
        <Form.Item name="target" label="归属">
          <Select options={[{ value: NEW, label: "新建文档" }, ...selectable.map((d) => ({ value: d.id, label: `${d.title}（新版本）` }))]}
            onChange={(v: string) => form.setFieldValue("versionLabel", nextVersionLabel(selectable.find((d) => d.id === v)))} />
        </Form.Item>
        {target === NEW && (
          <Form.Item name="title" label="文档标题" rules={[{ max: 200 }]}>
            <Input placeholder="留空使用文件名" />
          </Form.Item>
        )}
        <div className="form-row">
          <Form.Item name="versionLabel" label="版本号" rules={[{ required: true, whitespace: true, message: "请填写版本号" }, { max: 50 }]}>
            <Input placeholder="v1" />
          </Form.Item>
          <Form.Item name="effectiveFrom" label="生效日期" rules={[{ required: true, message: "请选择生效日期" }]}>
            <DatePicker className="full" allowClear={false} />
          </Form.Item>
          <Form.Item name="effectiveUntil" label="失效日期">
            <DatePicker className="full" placeholder="长期有效" />
          </Form.Item>
        </div>
        {requireApproval ? (
          <Alert type="info" showIcon className="form-last" title="本部署要求审批：上传后需先批准，再发布" />
        ) : (
          <Form.Item name="publish" valuePropName="checked" className="form-last">
            <Checkbox title="索引就绪后即可用于问答">上传后直接发布</Checkbox>
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
