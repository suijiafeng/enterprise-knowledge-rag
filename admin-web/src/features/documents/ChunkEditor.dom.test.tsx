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
    fireEvent.change(input, { target: { value: "已修改的内容。" } });
    fireEvent.click(screen.getByRole("button", { name: "保存并重新向量化" }));
    await waitFor(() => expect(client.saveChunks).toHaveBeenCalledTimes(1));
    expect(input.disabled).toBe(true);
    expect((screen.getByRole("button", named("拆分")) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", named("删除")) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve(chunks));
    expect((screen.getByLabelText("切块 1") as HTMLTextAreaElement).disabled).toBe(false);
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
