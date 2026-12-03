// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FeedbackBar } from "./FeedbackBar";

afterEach(cleanup);

it("keeps the chosen reason visible when a feedback draft is reopened", async () => {
  const onSubmit = vi.fn(async () => {});
  render(<FeedbackBar current={null} onSubmit={onSubmit} />);
  fireEvent.click(screen.getByRole("button", { name: "踩" }));
  fireEvent.mouseDown(screen.getByLabelText("点踩原因"));
  fireEvent.click(await screen.findByText("没答到"));
  fireEvent.change(screen.getByLabelText("补充说明"), { target: { value: "需要补充办理步骤" } });
  fireEvent.click(screen.getByRole("button", { name: "踩" }));
  fireEvent.click(screen.getByRole("button", { name: "踩" }));
  const picker = screen.getByLabelText("点踩原因").closest(".ant-select") as HTMLElement;
  expect(within(picker).getByText("没答到")).toBeTruthy();
  expect((screen.getByLabelText("补充说明") as HTMLInputElement).value).toBe("需要补充办理步骤");
  fireEvent.click(screen.getByRole("button", { name: /提\s*交/ }));
  expect(onSubmit).toHaveBeenCalledWith({ rating: "down", reason: "MISSING", comment: "需要补充办理步骤" });
});
