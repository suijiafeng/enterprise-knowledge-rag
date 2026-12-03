// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntegrationPage } from "./IntegrationPage";

const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  cleanup();
  if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});
const mockClipboard = (writeText: ReturnType<typeof vi.fn>) => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

describe("integration code controls", () => {
  it("explains an invalid theme and prevents copying invalid embed code", async () => {
    render(<IntegrationPage kbId="kb" kbName="虚构知识库" />);
    fireEvent.change(screen.getByLabelText("主题色"), { target: { value: "#wrong" } });
    expect(screen.getByLabelText("主题色").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("请输入 #rgb 或 #rrggbb 格式的颜色")).toBeTruthy();
    expect((screen.getAllByRole("button", { name: "复制代码" })[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("主题色"), { target: { value: "#abc" } });
    expect((screen.getAllByRole("button", { name: "复制代码" })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("reports clipboard failure with manual-copy guidance", async () => {
    mockClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    render(<IntegrationPage kbId="kb" kbName="虚构知识库" />);
    fireEvent.click(screen.getAllByRole("button", { name: "复制代码" })[0]!);
    expect(await screen.findByText("复制失败，请手动选中代码")).toBeTruthy();
    expect(screen.queryByText("已复制")).toBeNull();
  });

  it("clears the copied label when the snippet changes", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    render(<IntegrationPage kbId="kb" kbName="虚构知识库" />);
    fireEvent.click(screen.getAllByRole("button", { name: "复制代码" })[0]!);
    await screen.findByText("已复制");
    fireEvent.change(screen.getByLabelText("主题色"), { target: { value: "#abc" } });
    expect(screen.queryByText("已复制")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "复制代码" })[0]!);
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('themeColor="#abc"')));
  });
});
