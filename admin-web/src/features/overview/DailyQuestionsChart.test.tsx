// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DailyQuestionsChart } from "./DailyQuestionsChart";

afterEach(cleanup);

it("keeps the exact daily count available to keyboard users", () => {
  render(<DailyQuestionsChart data={[{ day: "11-18", count: 241 }, { day: "11-19", count: 167 }]} />);
  const point = screen.getByRole("img", { name: "11-19 问答 167 次" });
  expect(point.getAttribute("tabindex")).toBe("0");
  fireEvent.focus(point);
  expect(screen.getByRole("tooltip").textContent).toContain("167");
  fireEvent.blur(point);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("shows an honest empty state and can render a single zero-count day", () => {
  const { rerender, container } = render(<DailyQuestionsChart data={[]} />);
  expect(screen.getByText("暂无问答数据")).toBeTruthy();
  rerender(<DailyQuestionsChart data={[{ day: "11-19", count: 0 }]} />);
  expect(screen.getByRole("img", { name: "11-19 问答 0 次" })).toBeTruthy();
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
});
