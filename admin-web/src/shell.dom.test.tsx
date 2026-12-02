// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App, DevBanner } from "./App";
import { NAV, visibleNav } from "./nav";
import { LAZY_ROUTES } from "./routes";

afterEach(cleanup);

describe("console shell", () => {
  it("keeps environment guidance available without a permanent banner", () => {
    render(<DevBanner connected />);
    const note = screen.getByRole("note");
    const disclosure = note.querySelector("summary");
    expect(disclosure?.textContent).toBe("本地环境");
    expect(note.tagName).toBe("DETAILS");
    expect(note.hasAttribute("open")).toBe(false);
    expect(note.textContent).toContain("尚未接入生产服务");
    expect(note.textContent).toContain("请结合原文判断回答是否准确");
    expect(note.textContent).not.toContain("metadata-only");
    expect(document.querySelector(".ant-alert")).toBeNull();
  });

  it("lazy-loads every navigation entry as its own route", () => {
    expect(Object.keys(LAZY_ROUTES).sort()).toEqual(NAV.map((n) => n.key).sort());
  });

  it("trims the menu by role and shows everything in sample mode", () => {
    const keys = (roles?: string[]) => visibleNav(roles).map((n) => n.key);
    expect(keys(undefined)).toEqual(NAV.map((n) => n.key));
    expect(keys(["EMPLOYEE"])).toEqual(["overview", "qa", "records"]);
    expect(keys(["KB_OPERATOR"])).toEqual(["overview", "documents", "qa", "records", "debug", "evaluation", "integration", "settings"]);
    expect(keys(["IT_ADMIN"])).toEqual(["overview", "qa", "records", "integration", "users", "settings"]);
    expect(keys(["IT_ADMIN", "KB_OPERATOR"])).toEqual(NAV.map((n) => n.key));
    expect(keys([])).toEqual([]);
  });
});

it("窄屏导航展示完整名称，选择菜单后关闭并回到内容顶部", async () => {
  const { findByRole } = render(<App initialMode="sample" />);
  const content = document.querySelector<HTMLElement>(".shell-content")!;
  content.scrollTop = 200;
  fireEvent.click(screen.getByRole("button", { name: "打开导航" }));
  const drawer = await findByRole("dialog", { name: "功能导航" });
  expect(drawer.textContent).toContain("问答工作台");
  expect(drawer.textContent).toContain("问答记录");
  fireEvent.click(within(drawer).getByRole("menuitem", { name: "问答工作台" }));
  await findByRole("heading", { name: "问答工作台" });
  expect(screen.getByRole("button", { name: "打开导航" }).getAttribute("aria-expanded")).toBe("false");
  expect(content.scrollTop).toBe(0);
});
