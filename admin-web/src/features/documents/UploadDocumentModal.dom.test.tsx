// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigProvider } from "antd";
import { ApiError, type ApiClient, type DocumentInfo } from "../../api/client";
import { UploadDocumentModal, nextVersionLabel, titleFromFile } from "./UploadDocumentModal";

afterEach(cleanup);

const existing: DocumentInfo = { id: "d1", title: "年假办法", createdAt: "2030-01-01T00:00:00Z", versions: [{
  id: "v1", versionLabel: "v1", effectiveFrom: "2030-01-01T00:00:00Z", effectiveUntil: null, approved: true, published: true,
  withdrawn: false, superseded: false, indexStatus: "ready", indexError: null,
}] };

function clientWith(overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
  return {
    createDocument: vi.fn(async () => ({ id: "new-doc" })),
    createVersion: vi.fn(async () => ({ id: "new-version" })),
    upload: vi.fn(async () => ({ jobId: "j" })),
    transition: vi.fn(async () => {}),
    ...overrides,
  } as unknown as ApiClient & Record<string, ReturnType<typeof vi.fn>>;
}

function pick(name: string) {
  const input = document.querySelector<HTMLInputElement>(".ant-upload input[type=file]");
  if (!input) throw new Error("no upload input");
  const file = new File(["# 差旅办法\n\n出差住宿按城市分级。"], name, { type: "text/markdown" });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

describe("upload document modal", () => {
  it("derives the title and next version label", () => {
    expect(titleFromFile("差旅办法.md")).toBe("差旅办法");
    expect(titleFromFile("notes.TXT")).toBe("notes");
    expect(titleFromFile("员工手册.pdf")).toBe("员工手册");
    expect(titleFromFile("报销制度.DOCX")).toBe("报销制度");
    expect(nextVersionLabel(undefined)).toBe("v1");
    expect(nextVersionLabel(existing)).toBe("v2");
  });

  it("creates the document and version, uploads, then publishes in one step", async () => {
    const client = clientWith();
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open client={client} kbId="kb" docs={[]} onClose={() => {}} onUploaded={onUploaded} />);
    const ok = () => screen.getByRole("button", { name: /上\s*传\s*并\s*发\s*布/ });
    expect(ok().hasAttribute("disabled")).toBe(true);
    const file = pick("差旅办法.md");
    await waitFor(() => expect(ok().hasAttribute("disabled")).toBe(false));
    fireEvent.click(ok());
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("差旅办法", true));
    expect(client.createDocument).toHaveBeenCalledWith("kb", "差旅办法", expect.any(String));
    expect(client.createVersion).toHaveBeenCalledWith("kb", "new-doc", expect.objectContaining({ versionLabel: "v1" }), expect.any(String));
    expect(client.upload).toHaveBeenCalledWith("kb", "new-doc", "new-version", file, expect.any(String));
    expect(client.transition).toHaveBeenCalledTimes(1);
    expect(client.transition).toHaveBeenCalledWith("kb", "new-doc", "new-version", "publish", expect.any(String));
  });

  it("连续提交时只校验并上传一次", async () => {
    const client = clientWith();
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open client={client} kbId="kb" docs={[]} onClose={() => {}} onUploaded={onUploaded} />);
    pick("资料.md");
    const submit = screen.getByRole("button", { name: /上传并发布/ });
    await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(false));
    act(() => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    expect(submit.hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(client.createDocument).toHaveBeenCalledTimes(1);
    expect(client.upload).toHaveBeenCalledTimes(1);
  });

  it("重试只补做失败的步骤，不重复建文档、建版本或上传", async () => {
    const client = clientWith({
      createDocument: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ id: "new-doc" }),
      createVersion: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ id: "v" }),
      upload: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ jobId: "j" }),
      transition: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue(undefined),
    });
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open client={client} kbId="kb" docs={[]} onClose={() => {}} onUploaded={onUploaded} />);
    pick("资料.md");
    const submit = screen.getByRole("button", { name: /上传并发布/ });
    await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(false));
    for (const step of ["新建文档", "新建版本", "上传内容", "发布"]) {
      fireEvent.click(submit);
      await screen.findByText(new RegExp(step + "失败"));
    }
    fireEvent.click(submit);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("资料", true));
    for (const method of [client.createDocument, client.createVersion, client.upload, client.transition]) {
      const calls = vi.mocked(method).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[0]!.at(-1)).toMatch(/^[0-9a-f-]{36}$/i);
      expect(calls[1]!.at(-1)).toBe(calls[0]!.at(-1));
    }
    expect(client.transition).toHaveBeenLastCalledWith("kb", "new-doc", "v", "publish", expect.any(String));
  });

  it("only uploads when the deployment requires a separate approval", async () => {
    const client = clientWith();
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open requireApproval client={client} kbId="kb" docs={[]} onClose={() => {}} onUploaded={onUploaded} />);
    expect(screen.getByText(/本部署要求审批/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    pick("员工手册.pdf");
    const ok = () => screen.getByRole("button", { name: /^上\s*传$/ });
    await waitFor(() => expect(ok().hasAttribute("disabled")).toBe(false));
    fireEvent.click(ok());
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("员工手册", false));
    expect(client.transition).not.toHaveBeenCalled();
  });

  it("accepts pdf and docx files", () => {
    render(<UploadDocumentModal open client={clientWith()} kbId="kb" docs={[]} onClose={() => {}} onUploaded={() => {}} />);
    expect(document.querySelector(".ant-upload input[type=file]")?.getAttribute("accept")).toBe(".md,.markdown,.txt,.pdf,.docx");
  });

  it("adds a version to an existing document and says which step failed", async () => {
    const client = clientWith({ upload: vi.fn(async () => { throw new ApiError(409, "CONTENT_EXISTS", "内容已存在"); }) });
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open client={client} kbId="kb" docs={[existing]} presetDocId="d1" onClose={() => {}} onUploaded={onUploaded} />);
    expect((screen.getByPlaceholderText("v1") as HTMLInputElement).value).toBe("v2");
    pick("年假办法-v2.md");
    await waitFor(() => expect(screen.getByRole("button", { name: /上\s*传/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /上\s*传/ }));
    expect(await screen.findByText(/上传内容失败：内容已存在/)).toBeTruthy();
    expect(client.createDocument).not.toHaveBeenCalled();
    expect(client.transition).not.toHaveBeenCalled();
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("starts a fresh form when reopening after an existing-document upload", async () => {
    const props = { client: clientWith(), kbId: "kb", docs: [existing], onClose: () => {}, onUploaded: () => {} };
    const modal = (open: boolean, presetDocId?: string) => <ConfigProvider theme={{ token: { motion: false } }}>
      <UploadDocumentModal {...props} open={open} presetDocId={presetDocId} />
    </ConfigProvider>;
    const view = render(modal(true, "d1"));
    fireEvent.change(screen.getByPlaceholderText("v1"), { target: { value: "v7" } });
    view.rerender(modal(false, "d1"));
    await waitFor(() => expect(screen.queryByPlaceholderText("v1")).toBeNull());
    view.rerender(modal(true));
    expect(await screen.findByPlaceholderText("留空使用文件名")).toBeTruthy();
    expect((screen.getByPlaceholderText("v1") as HTMLInputElement).value).toBe("v1");
  });

  it("keeps the submitted target and file locked until the upload finishes", async () => {
    let resolve!: (value: { jobId: string }) => void;
    const client = clientWith({ upload: vi.fn(() => new Promise<{ jobId: string }>(r => { resolve = r; })) });
    const onClose = vi.fn();
    const onUploaded = vi.fn();
    render(<UploadDocumentModal open client={client} kbId="kb" docs={[existing]} presetDocId="d1" onClose={onClose} onUploaded={onUploaded} />);
    pick("年假办法-v2.md");
    const submit = screen.getByRole("button", { name: /上\s*传\s*并\s*发\s*布/ });
    await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(client.upload).toHaveBeenCalledTimes(1));
    expect((screen.getByPlaceholderText("v1") as HTMLInputElement).disabled).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[type="file"]')!.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", keyCode: 27 });
    expect(onClose).not.toHaveBeenCalled();
    resolve({ jobId: "j" });
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("年假办法", true));
    expect((screen.getByPlaceholderText("v1") as HTMLInputElement).disabled).toBe(false);
  });
});
