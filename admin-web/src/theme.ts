import type { ThemeConfig } from "antd";

/** Shared palette for the console and its lazy-loaded pages. */
export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: "#2f5bd3", colorInfo: "#2f5bd3", colorLink: "#2f5bd3",
    colorSuccess: "#13743f", colorWarning: "#9a670f", colorError: "#b43b2b",
    colorSuccessBg: "#edf7f0", colorWarningBg: "#fff8e8", colorErrorBg: "#fdf1ef", colorInfoBg: "#eef2fb",
    colorBgLayout: "#f5f6f8", colorBgContainer: "#ffffff",
    colorBorder: "#d7dce3", colorBorderSecondary: "#e2e5e9",
    colorText: "#20252c", colorTextSecondary: "#596579", colorTextTertiary: "#667085",
    colorTextPlaceholder: "#667085",
    borderRadius: 8, borderRadiusLG: 12, fontSize: 14,
    controlHeight: 36, controlHeightSM: 28, controlHeightLG: 44,
    fontFamily: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif',
    boxShadow: "0 2px 8px rgba(24,32,44,0.06)",
    boxShadowSecondary: "0 8px 32px rgba(24,32,44,0.10)",
  },
  components: {
    Button: { primaryShadow: "none", defaultShadow: "none", dangerShadow: "none", fontWeight: 500 },
    Layout: { bodyBg: "#f5f6f8", headerBg: "#ffffff", siderBg: "#1e2635" },
    Menu: {
      itemHeight: 36, itemMarginBlock: 4, itemBorderRadius: 8,
      itemSelectedBg: "#eef2fb", itemSelectedColor: "#2f5bd3", itemHoverBg: "#f5f6f8",
      darkItemBg: "#1e2635", darkItemSelectedBg: "#303d55", darkItemSelectedColor: "#ffffff",
      darkItemHoverBg: "#283346", darkItemColor: "#b8c2d3", activeBarBorderWidth: 0,
    },
    Card: { headerHeight: 56, headerFontSize: 15, bodyPadding: 24, headerPadding: 24 },
    Table: { headerBg: "#f8f9fb", headerColor: "#596579", rowHoverBg: "#f5f7fb", cellPaddingBlock: 16, cellPaddingBlockSM: 12 },
    Typography: { titleMarginTop: 0, titleMarginBottom: 8, fontWeightStrong: 600 },
    Tabs: { titleFontSize: 14, horizontalItemGutter: 24 },
  },
};
