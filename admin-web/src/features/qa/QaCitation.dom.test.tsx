// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QaWorkbench } from "./QaWorkbench";
import { qaFixture } from "./fixtures";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("默认收起离线回放，展开后仍能播放并保留来源核验提示", () => {
  vi.useFakeTimers();
  render(<QaWorkbench data={qaFixture} />);
  expect(screen.queryByRole("button", { name: `体验示例问题：${qaFixture.sample.question}` })).toBeNull();
  const toggle = screen.getByRole("button", { name: "离线回放" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: `体验示例问题：${qaFixture.sample.question}` }));
  act(() => vi.runAllTimers());
  expect(screen.getByRole("button", { name: "再次回放" })).toBeTruthy();
  expect(screen.getAllByText("来源信息检查通过，请核对内容")).toHaveLength(2);
});

it("点击回答中的引用会打开已收起的来源并定位到引用条目", () => {
  render(<QaWorkbench data={qaFixture} />);
  fireEvent.click(screen.getByRole("button", { name: "收起检索来源" }));
  expect(document.querySelector("[data-qa-citation='1']")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "来源 1" }));
  const target = document.querySelector("[data-qa-citation='1']");
  expect(target?.classList.contains("active")).toBe(true);
  expect(document.activeElement).toBe(target);
  fireEvent.click(screen.getByRole("button", { name: "返回回答" }));
  const mark = screen.getByRole("button", { name: "来源 1" });
  expect(document.activeElement).toBe(mark);
  expect(mark.title).toContain("员工手册 v3.2.pdf");
});
