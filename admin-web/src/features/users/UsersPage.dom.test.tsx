// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigProvider } from "antd";
import type { ApiClient, DirectoryUser, Grant } from "../../api/client";
import { UserPicker, UsersPage, userLabel } from "./UsersPage";

afterEach(cleanup);

const A1 = "00000000-0000-4000-8000-0000000000a1";
const A3 = "00000000-0000-4000-8000-0000000000a3";
const directory: DirectoryUser[] = [
  { id: A1, displayName: "林知远（示例）", email: "lin@example.com", department: "信息技术部" },
  { id: A3, displayName: "陈一鸣（示例）", email: "chen@example.com", department: "财务部" },
];

function clientWith(grants: Grant[]) {
  return {
    me: vi.fn(async () => ({ userId: A1, enterpriseId: "e", roles: ["IT_ADMIN"], knowledgeBaseIds: [] })),
    rolePolicy: vi.fn(async () => ({ roles: [], actions: [], rules: {} })),
    adminKnowledgeBases: vi.fn(async () => [{ id: "kb", name: "员工制度", memberCount: grants.length, createdAt: "2030-01-01T00:00:00Z" }]),
    grants: vi.fn(async () => grants),
    users: vi.fn(async (q: string) => directory.filter((u) => !q || userLabel(u).includes(q) || u.id === q)),
    grant: vi.fn(async () => {}),
    revoke: vi.fn(async () => {}),
    accounts: vi.fn(async () => []),
  } as unknown as ApiClient & Record<string, ReturnType<typeof vi.fn>>;
}

/** 管理员默认落在「账号」页，授权在第二个页签。 */
async function openGrants() {
  fireEvent.click(await screen.findByRole("tab", { name: "知识库授权" }));
}

describe("grants by name", () => {
  it("shows member names instead of raw ids, and marks members missing from the directory", async () => {
    const client = clientWith([
      { userId: A1, grantedAt: "2030-01-01T00:00:00Z", displayName: "林知远（示例）", email: "lin@example.com", department: "信息技术部" },
      { userId: "00000000-0000-4000-8000-0000000000ff", grantedAt: "2030-01-02T00:00:00Z", displayName: null },
    ]);
    render(<UsersPage client={client} />);
    await openGrants();
    expect(await screen.findByText("林知远（示例）")).toBeTruthy();
    expect(screen.getByText("信息技术部 · lin@example.com")).toBeTruthy();
    expect(screen.getByText("未同步到目录")).toBeTruthy();
    expect(screen.queryByText(A1)).toBeNull();
  });

  it("searches the directory by name and grants the picked user by id", async () => {
    const client = clientWith([{ userId: A1, grantedAt: "2030-01-01T00:00:00Z", displayName: "林知远（示例）" }]);
    render(<UsersPage client={client} />);
    await openGrants();
    const picker = await screen.findByLabelText("选择用户");
    fireEvent.mouseDown(picker);
    fireEvent.change(picker, { target: { value: "财务" } });
    await waitFor(() => expect(client.users).toHaveBeenLastCalledWith("财务"));
    fireEvent.click(await screen.findByText("陈一鸣（示例）", { selector: ".user-option span" }));
    fireEvent.click(screen.getByRole("button", { name: /授\s*权/ }));
    await waitFor(() => expect(client.grant).toHaveBeenCalledWith("kb", A3));
    expect(await screen.findByText("已授权，下一次请求立即生效")).toBeTruthy();
  });

  it("still allows granting a pasted user id that is not in the directory", async () => {
    const client = clientWith([]);
    const unknown = "00000000-0000-4000-8000-0000000000ee";
    render(<UsersPage client={client} />);
    await openGrants();
    const picker = await screen.findByLabelText("选择用户");
    fireEvent.mouseDown(picker);
    fireEvent.change(picker, { target: { value: unknown } });
    fireEvent.click(await screen.findByText("按 ID 授权"));
    fireEvent.click(screen.getByRole("button", { name: /授\s*权/ }));
    await waitFor(() => expect(client.grant).toHaveBeenCalledWith("kb", unknown));
  });

  it("exposes knowledge base selection as named buttons and clears the prior member choice", async () => {
    const client = clientWith([]);
    vi.mocked(client.adminKnowledgeBases).mockResolvedValue([
      { id: "kb", name: "员工制度", memberCount: 0, createdAt: "2030-01-01T00:00:00Z" },
      { id: "kb-dev", name: "研发资料", memberCount: 0, createdAt: "2030-01-01T00:00:00Z" },
    ]);
    render(<UsersPage client={client} />);
    await openGrants();
    const picker = await screen.findByLabelText("选择用户");
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByText("陈一鸣（示例）", { selector: ".user-option span" }));
    fireEvent.click(screen.getByRole("button", { name: "选择知识库 研发资料" }));
    await waitFor(() => expect(client.grants).toHaveBeenLastCalledWith("kb-dev"));
    expect(screen.getByRole("button", { name: "选择知识库 研发资料" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "授权访问" }).hasAttribute("disabled")).toBe(true);
  });

  it("creates a knowledge base from a labeled dialog and closes it after success", async () => {
    const client = clientWith([]);
    const created = { id: "kb-new", name: "新制度库", memberCount: 0, createdAt: "2030-01-01T00:00:00Z" };
    client.createKnowledgeBase = vi.fn(async () => created);
    render(<ConfigProvider theme={{ token: { motion: false } }}><UsersPage client={client} /></ConfigProvider>);
    await openGrants();
    fireEvent.click(screen.getByRole("button", { name: "新建知识库" }));
    const dialog = await screen.findByRole("dialog", { name: "新建知识库" });
    expect(within(dialog).getByRole("button", { name: "创建知识库" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("知识库名称"), { target: { value: " 新制度库 " } });
    vi.mocked(client.adminKnowledgeBases).mockResolvedValue([created]);
    fireEvent.click(within(dialog).getByRole("button", { name: "创建知识库" }));
    await waitFor(() => expect(client.createKnowledgeBase).toHaveBeenCalledWith("新制度库"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "新建知识库" })).toBeNull());
    expect(await screen.findByRole("button", { name: "选择知识库 新制度库" })).toBeTruthy();
  });

  it("requires confirmation with the target member and knowledge base before revoking", async () => {
    const client = clientWith([{ userId: A1, grantedAt: "2030-01-01T00:00:00Z", displayName: "林知远（示例）" }]);
    render(<UsersPage client={client} />);
    await openGrants();
    fireEvent.click(await screen.findByRole("button", { name: "撤销 林知远（示例） 的访问" }));
    expect(await screen.findByText("撤销「林知远（示例）」对「员工制度」的访问？")).toBeTruthy();
    expect(screen.getByText("下一次请求立即生效；该用户基于此库的历史回答将被隐藏。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));
    expect(client.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "撤销 林知远（示例） 的访问" }));
    fireEvent.click(await screen.findByRole("button", { name: /^撤\s*销$/ }));
    await waitFor(() => expect(client.revoke).toHaveBeenCalledWith("kb", A1));
  });

  it("distinguishes directory failures from empty results and allows retry", async () => {
    const client = clientWith([]);
    vi.mocked(client.users).mockRejectedValueOnce(new Error("offline"));
    render(<UserPicker client={client} granted={new Set()} value={undefined} onChange={() => {}} />);
    expect(await screen.findByText("用户搜索失败")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重试搜索" }));
    await waitFor(() => expect(client.users).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("用户搜索失败")).toBeNull());
  });
});
