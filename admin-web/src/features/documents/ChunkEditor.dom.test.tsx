// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient, ChunkView } from "../../api/client";
import { ChunkEditor } from "./ChunkEditor";

const chunks: ChunkView[] = [{ id: "c1", seq: 0, startOffset: 0, endOffset: 8, text: "虚构文档的内容。" }];
const props = { kbId: "kb", documentId: "doc", versionId: "v1", title: "虚构文档 v1", onSaved: vi.fn() };
const named = (text: string) => ({ name: new RegExp(`^${text.split("").join("\\s*")}$`) });
afterEach(cleanup);

describe("chunk editor recovery and pending state", () => {
  it("locks the submitted draft until save finishes so late edits cannot be overwritten", async () => {
    let resolve!: (value: ChunkView[]) => void;
    const client = { chunks: vi.fn(async () => chunks), saveChunks: vi.fn(() => new Promise<ChunkView[]>(r => { resolve = r; })) } as unknown as ApiClient;
    render(<ChunkEditor {...props} client={client} />);
    const input = await screen.findByLabelText("切块 1") as HTMLTextAreaElement;
    expect(input.readOnly).toBe(true);
    fireEvent.click(screen.getByRole("button", named("拆分")));
    const splitInput = await screen.findByLabelText("切块 1") as HTMLTextAreaElement;
    expect(splitInput.value).toBe("虚构文档");
    fireEvent.click(screen.getByRole("button", { name: "保存并更新检索" }));
    await waitFor(() => expect(client.saveChunks).toHaveBeenCalledTimes(1));
    expect(splitInput.disabled).toBe(true);
    for (const name of ["拆分", "删除"]) {
      for (const button of screen.getAllByRole("button", named(name))) expect((button as HTMLButtonElement).disabled).toBe(true);
    }
    await act(async () => resolve(chunks));
    expect((screen.getByLabelText("切块 1") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("rejects deleting the only copy of a source passage before saving", async () => {
    const client = { chunks: vi.fn(async () => chunks), saveChunks: vi.fn() } as unknown as ApiClient;
    render(<ChunkEditor {...props} client={client} />);
    fireEvent.click(await screen.findByRole("button", named("拆分")));
    fireEvent.click(screen.getAllByRole("button", named("删除"))[0]!);
    expect(await screen.findByText(/删除后会遗漏原文/)).toBeTruthy();
    expect(screen.getByLabelText("切块 2")).toBeTruthy();
    expect(client.saveChunks).not.toHaveBeenCalled();
  });

  it("retries a failed read inside the drawer without closing it", async () => {
    const client = { chunks: vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(chunks) } as unknown as ApiClient;
    render(<ChunkEditor {...props} client={client} />);
    await screen.findByText("切块读取失败");
    fireEvent.click(screen.getByRole("button", named("重试")));
    expect(await screen.findByLabelText("切块 1")).toBeTruthy();
    expect(client.chunks).toHaveBeenCalledTimes(2);
  });
});
