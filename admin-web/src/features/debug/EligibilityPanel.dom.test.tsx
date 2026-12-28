// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type DocumentInfo, type EligibilityItem } from "../../api/client";
import { EligibilityPanel, instantToZonePickerValue, sortEligibility, upcomingEffectivePresets, zonePickerValueToIso } from "./EligibilityPanel";

dayjs.extend(utc);
afterEach(cleanup);

const docs: DocumentInfo[] = [
  {
    id: "d1",
    title: "员工手册",
    createdAt: "2026-01-01T00:00:00Z",
    versions: [
      { id: "v1", versionLabel: "2026版", effectiveFrom: "2025-12-31T16:00:00Z", effectiveUntil: "2026-12-31T16:00:00Z", approved: true, published: true, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
      { id: "v2", versionLabel: "2027版", effectiveFrom: "2026-12-31T16:00:00Z", effectiveUntil: null, approved: true, published: true, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
    ],
  },
  {
    id: "d2",
    title: "差旅标准",
    createdAt: "2026-01-01T00:00:00Z",
    versions: [
      { id: "v3", versionLabel: "v3-撤回", effectiveFrom: "2027-02-28T16:00:00Z", effectiveUntil: null, approved: true, published: true, withdrawn: true, superseded: false, indexStatus: "ready", indexError: null },
      { id: "v4", versionLabel: "v4-仅批准未发布", effectiveFrom: "2027-03-31T16:00:00Z", effectiveUntil: null, approved: true, published: false, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
      { id: "v5", versionLabel: "2027版", effectiveFrom: "2026-12-31T16:00:00Z", effectiveUntil: null, approved: true, published: true, withdrawn: false, superseded: false, indexStatus: "ready", indexError: null },
    ],
  },
];

const items: EligibilityItem[] = [
  { documentId: "d1", title: "员工手册", outcome: "ELIGIBLE", versionId: "v1" },
  { documentId: "d2", title: "差旅标准", outcome: "NO_EVIDENCE", versionId: null },
  { documentId: "d3", title: "报销制度", outcome: "INDEX_NOT_READY", versionId: null },
  { documentId: "d4", title: "考勤规范", outcome: "CONFLICT", versionId: null },
];

describe("EligibilityPanel", () => {
  it("projects instants to business-zone picker wall clock and converts back to exact UTC ISO regardless of host TZ", () => {
    const shanghaiPicker = instantToZonePickerValue("2026-12-31T16:00:00Z", "Asia/Shanghai");
    expect(shanghaiPicker.format("YYYY-MM-DD HH:mm")).toBe("2027-01-01 00:00");
    expect(zonePickerValueToIso(shanghaiPicker, "Asia/Shanghai")).toBe("2026-12-31T16:00:00.000Z");

    // 即使宿主机自身在 TZ=America/New_York 且 2026-03-08 02:30 属于宿主机春调跳空，
    // 投影 Asia/Shanghai 的 2026-03-08 02:30 也不得被宿主机跳过一小时。
    const shanghaiDuringNyGap = instantToZonePickerValue("2026-03-07T18:30:00Z", "Asia/Shanghai");
    expect(shanghaiDuringNyGap.format("YYYY-MM-DD HH:mm")).toBe("2026-03-08 02:30");
    expect(zonePickerValueToIso(shanghaiDuringNyGap, "Asia/Shanghai")).toBe("2026-03-07T18:30:00.000Z");

    const nyDstPicker = instantToZonePickerValue("2026-07-01T12:30:00Z", "America/New_York");
    expect(nyDstPicker.format("YYYY-MM-DD HH:mm")).toBe("2026-07-01 08:30");
    expect(zonePickerValueToIso(nyDstPicker, "America/New_York")).toBe("2026-07-01T12:30:00.000Z");

    const utcPicker = instantToZonePickerValue("2027-01-01T08:00:00Z", "UTC");
    expect(utcPicker.format("YYYY-MM-DD HH:mm")).toBe("2027-01-01 08:00");
    expect(zonePickerValueToIso(utcPicker, "UTC")).toBe("2027-01-01T08:00:00.000Z");
  });

  it("shifts DST spring-forward gap times forward and prefers the earlier offset on fall-back overlaps", () => {
    // America/New_York: 2026-03-08 02:00 EST -> 03:00 EDT; 02:30 不存在，应前移至 03:30 EDT (07:30Z)
    expect(zonePickerValueToIso(dayjs.utc("2026-03-08T02:30:00Z"), "America/New_York")).toBe("2026-03-08T07:30:00.000Z");
    // Europe/Berlin: 2026-03-29 02:00 CET -> 03:00 CEST; 02:30 应前移至 03:30 CEST (01:30Z)
    expect(zonePickerValueToIso(dayjs.utc("2026-03-29T02:30:00Z"), "Europe/Berlin")).toBe("2026-03-29T01:30:00.000Z");
    // Australia/Lord_Howe: 2026-10-04 02:00 +10:30 -> 02:30 +11:00; 02:15 应前移 30 分钟至 02:45 +11:00 (15:45Z)
    expect(zonePickerValueToIso(dayjs.utc("2026-10-04T02:15:00Z"), "Australia/Lord_Howe")).toBe("2026-10-03T15:45:00.000Z");
    // 秋调重叠优先取较早偏移（与 Java LocalDateTime.atZone 一致）
    expect(zonePickerValueToIso(dayjs.utc("2026-11-01T01:30:00Z"), "America/New_York")).toBe("2026-11-01T05:30:00.000Z");
    expect(zonePickerValueToIso(dayjs.utc("2026-10-25T02:30:00Z"), "Europe/Berlin")).toBe("2026-10-25T00:30:00.000Z");
  });

  it("orders blocking outcomes ahead of eligible documents", () => {
    expect(sortEligibility(items).map((item) => item.outcome)).toEqual(["CONFLICT", "INDEX_NOT_READY", "NO_EVIDENCE", "ELIGIBLE"]);
  });

  it("extracts only published non-withdrawn future boundaries and annotates shared effective dates", () => {
    const presets = upcomingEffectivePresets(docs, "Asia/Shanghai", Date.parse("2026-06-01T00:00:00Z"));
    expect(presets).toHaveLength(1);
    expect(presets[0]!.label).toBe("员工手册 2027版 等 2 项（2027-01-01）");
    expect(presets[0]!.value.format("YYYY-MM-DD HH:mm")).toBe("2027-01-01 00:00");
    expect(zonePickerValueToIso(presets[0]!.value, "Asia/Shanghai")).toBe("2026-12-31T16:00:00.000Z");
  });

  it("expands automatically when conflicts or unindexed versions exist, keeps alert tags reserved for blockers without redundant stacked bar, and resolves version labels", () => {
    const { container } = render(<EligibilityPanel items={items} docs={docs} at="2026-06-01T00:00:00Z" zone="Asia/Shanghai" loading={false} onRefresh={vi.fn()} />);
    expect(screen.getByText("效力冲突 1")).toBeTruthy();
    expect(screen.getByText("索引未就绪 1")).toBeTruthy();
    expect(screen.getByText("可检索 1")).toBeTruthy();
    expect(screen.getByText("无生效版本 1")).toBeTruthy();
    expect(container.querySelector(".ant-tag-green")).toBeNull();
    expect(container.querySelector(".eligibility-tag-critical")).toBeTruthy();
    expect(container.querySelector(".eligibility-bar")).toBeNull();
    expect(screen.getByText("考勤规范")).toBeTruthy();
    expect(screen.getByText("多版本冲突 · 已停用")).toBeTruthy();
    expect(screen.getByText("索引未完成 · 不回退旧版")).toBeTruthy();
    expect(screen.getByText("当前时点无生效版本")).toBeTruthy();
    expect(screen.getByText("2026版")).toBeTruthy();
    expect(screen.getByText(/2026-01-01 → 2027-01-01/)).toBeTruthy();
  });

  it("renders a 3-column table skeleton matching the loaded layout during initial check", () => {
    const { container } = render(<EligibilityPanel items={undefined} docs={[]} at={null} zone="Asia/Shanghai" loading={true} onRefresh={vi.fn()} />);
    const skeleton = screen.getByRole("status", { name: "正在检测知识库效力状态" });
    expect(skeleton.textContent).toContain("文档");
    expect(skeleton.textContent).toContain("效力状态");
    expect(skeleton.textContent).toContain("生效版本 / 说明");
    expect(container.querySelectorAll(".eligibility-skeleton-row")).toHaveLength(3);
  });

  it("starts collapsed when every document is eligible and expands on each new zero-result trace key", () => {
    const { rerender } = render(<EligibilityPanel items={[items[0]!]} docs={docs} at={null} zone="Asia/Shanghai" loading={false} onRefresh={vi.fn()} />);
    expect(screen.getByText("当前时刻")).toBeTruthy();
    expect(screen.queryByText("2026版")).toBeNull();

    rerender(<EligibilityPanel items={[items[0]!]} docs={docs} at={null} zone="Asia/Shanghai" loading={false} autoExpandKey="trace-1" onRefresh={vi.fn()} />);
    expect(screen.getByText("2026版")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "收起效力明细" }));
    expect(screen.queryByText("2026版")).toBeNull();

    rerender(<EligibilityPanel items={[items[0]!]} docs={docs} at={null} zone="Asia/Shanghai" loading={false} autoExpandKey="trace-2" onRefresh={vi.fn()} />);
    expect(screen.getByText("2026版")).toBeTruthy();
  });

  it("preserves ApiError code and requestId with a single concrete retry button and does not leave details stuck open after recovery", () => {
    const onRefresh = vi.fn();
    const { rerender } = render(
      <EligibilityPanel
        items={undefined}
        docs={[]}
        at={null}
        zone="Asia/Shanghai"
        loading={false}
        error={new ApiError(403, "FORBIDDEN", "Access denied", "req-42")}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getByText(/Access denied/)).toBeTruthy();
    expect(screen.getByText(/FORBIDDEN/)).toBeTruthy();
    expect(screen.getByText(/req-42/)).toBeTruthy();
    const retryButtons = screen.getAllByRole("button", { name: "重新检测效力" });
    expect(retryButtons).toHaveLength(1);
    fireEvent.click(retryButtons[0]!);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerender(<EligibilityPanel items={[items[0]!]} docs={docs} at={null} zone="Asia/Shanghai" loading={false} error={undefined} onRefresh={onRefresh} />);
    expect(screen.getByText("可检索 1")).toBeTruthy();
    expect(screen.queryByText("2026版")).toBeNull();
  });

  it("uses accurate empty copy when no document versions exist to evaluate", () => {
    render(<EligibilityPanel items={[]} docs={[]} at={null} zone="Asia/Shanghai" loading={false} onRefresh={vi.fn()} />);
    expect(screen.getByText("当前知识库暂无可评估的文档版本")).toBeTruthy();
  });
});
