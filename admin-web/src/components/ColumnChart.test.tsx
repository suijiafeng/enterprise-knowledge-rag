// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ColumnChart, RatioChart } from "./ColumnChart";

afterEach(cleanup);

it("makes exact column values available without a pointer", () => {
  render(<ColumnChart label="检索耗时" points={[{ key: "a", label: "1", value: 18, detail: "第 1 题 · 18 ms" }]} />);
  const point = screen.getByRole("img", { name: "第 1 题 · 18 ms" });
  expect(point.getAttribute("tabindex")).toBe("0");
  fireEvent.focus(point);
  expect(screen.getByRole("tooltip").textContent).toContain("18 ms");
  fireEvent.blur(point);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("keeps missing ratio data distinct from zero for keyboard users", () => {
  render(<RatioChart label="评测比例" items={[{ key: "a", label: "忠实度", value: null, text: "未评审" }]} />);
  const point = screen.getByRole("img", { name: "忠实度 未评审" });
  expect(point.getAttribute("tabindex")).toBe("0");
  fireEvent.focus(point);
  expect(screen.getByRole("tooltip").textContent).toBe("忠实度 未评审");
  expect(screen.getByText("无数据")).toBeTruthy();
});
