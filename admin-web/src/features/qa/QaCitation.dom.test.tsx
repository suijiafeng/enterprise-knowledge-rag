// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QaWorkbench } from "./QaWorkbench";
import { qaFixture } from "./fixtures";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("按回答中的编号定位原文，其他检索结果单独收起", () => {
  const sources = [...qaFixture.sources].reverse();
  render(<QaWorkbench data={{ ...qaFixture, sources }} />);
  expect(document.querySelectorAll("[data-qa-citation]")).toHaveLength(2);
  expect(screen.getByText("考勤制度.txt").closest("details")?.open).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "来源 1" }));
  expect(document.activeElement?.textContent).toContain("#002");
});

it("悬停另一条引用时只高亮一条，仍能返回原编号", () => {
  render(<QaWorkbench data={qaFixture} />);
  const first = screen.getByRole("button", { name: "来源 1" });
  const second = screen.getByRole("button", { name: "来源 2" });
  fireEvent.click(first);
  fireEvent.mouseEnter(second);
  expect(document.querySelectorAll(".source-card.active")).toHaveLength(1);
  expect(document.querySelector(".source-card.active")?.getAttribute("data-qa-citation")).toBe("2");
  fireEvent.mouseLeave(second);
  expect(document.querySelector(".source-card.active")?.getAttribute("data-qa-citation")).toBe("1");
  fireEvent.click(screen.getByRole("button", { name: "返回回答" }));
  expect(document.activeElement).toBe(first);
});

it("在原文摘录中按 Esc 返回回答里的对应引用", () => {
  render(<QaWorkbench data={qaFixture} />);
  const origin = screen.getByRole("button", { name: "来源 2" });
  fireEvent.click(origin);
  expect(screen.getByText(qaFixture.sample.citations[1]!.excerpt).tagName).toBe("BLOCKQUOTE");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.activeElement).toBe(origin);
});

it("切到没有问答的会话时清空上一条的引用与回放", () => {
  render(<QaWorkbench data={qaFixture} />);
  fireEvent.click(screen.getByRole("button", { name: "离线回放" }));
  fireEvent.click(screen.getByText("VPN 申请"));
  expect(document.querySelector("[data-qa-citation]")).toBeNull();
  expect(screen.queryByText(qaFixture.sample.question)).toBeNull();
  expect(screen.queryByText("离线回放")).toBeNull();
  fireEvent.click(screen.getByText("年假与请假咨询"));
  expect(screen.getByRole("button", { name: "离线回放" }).getAttribute("aria-expanded")).toBe("false");
});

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
