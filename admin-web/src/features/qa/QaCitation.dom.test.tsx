// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { QaWorkbench } from "./QaWorkbench";
import { qaFixture } from "./fixtures";

afterEach(cleanup);

it("点击回答中的引用会打开已收起的来源并定位到引用条目", () => {
  render(<QaWorkbench data={qaFixture} />);
  fireEvent.click(screen.getByRole("button", { name: "收起检索来源" }));
  expect(document.querySelector("[data-qa-citation='1']")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "来源 1" }));
  const target = document.querySelector("[data-qa-citation='1']");
  expect(target?.classList.contains("active")).toBe(true);
  expect(document.activeElement).toBe(target);
});
