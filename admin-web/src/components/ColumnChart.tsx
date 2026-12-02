import { useState } from "react";
import { useElementWidth } from "./useElementWidth";

export interface ColumnPoint {
  key: string;
  label: string;
  value: number;
  detail: string;
  tone?: "ink" | "alert" | "neutral";
}

const FILL = { ink: "var(--zk-accent, #2f5bd3)", alert: "#b43b2b", neutral: "#b6c5e6" };

/** 带水平参考线和悬浮说明的柱图。高度由数据决定，不写死。 */
export function ColumnChart({ label, points }: { label: string; points: ColumnPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width } = useElementWidth(640);
  const height = 196;
  const padL = 40;
  const padR = 8;
  const padT = 12;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const max = Math.max(1, ...points.map((point) => point.value));
  const slot = points.length ? innerW / points.length : innerW;
  const barW = Math.max(3, Math.min(28, slot * 0.52));
  const labelEvery = Math.max(1, Math.ceil(44 / slot));
  const labelLimit = Math.max(1, Math.floor(slot * labelEvery / 12) - 1);
  const ticks = 4;

  return (
    <div ref={ref} className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" aria-label={label}>
        {Array.from({ length: ticks + 1 }, (_, index) => {
          const ratio = index / ticks;
          const y = padT + innerH - ratio * innerH;
          return (
            <g key={index}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#e6e9ef" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 3} textAnchor="end" className="chart-tick">{Math.round(max * ratio)}</text>
            </g>
          );
        })}
        {points.map((point, index) => {
          const barH = (point.value / max) * innerH;
          const x = padL + slot * index + (slot - barW) / 2;
          const y = padT + innerH - barH;
          return (
            <g key={point.key} role="img" aria-label={point.detail} tabIndex={0} className="chart-point"
              onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}>
              <title>{point.detail}</title>
              <rect x={x} y={y} width={barW} height={Math.max(barH, point.value > 0 ? 1 : 0)} rx="2" fill={FILL[point.tone ?? "neutral"]} />
              {points.length <= 12 && index % labelEvery === 0 && (
                <text x={padL + slot * index + slot / 2} y={height - 8} textAnchor="middle" className="chart-tick">{point.label.length > labelLimit ? `${point.label.slice(0, labelLimit)}…` : point.label}</text>
              )}
            </g>
          );
        })}
      </svg>
      {hover != null && points[hover] && (
        <div className="chart-tip" role="tooltip">
          {points[hover].detail}
        </div>
      )}
    </div>
  );
}

export function RatioChart({ label, items }: {
  label: string;
  items: { key: string; label: string; value: number | null; text: string }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width } = useElementWidth(560);
  const rowH = 32;
  const padL = 72;
  const padR = Math.max(96, ...items.map((item) => Array.from(item.text).reduce((size, char) => size + (char.charCodeAt(0) > 255 ? 12 : 8), 24)));
  const padT = 6;
  const height = padT + items.length * rowH + 18;
  const innerW = width - padL - padR;
  return (
    <div ref={ref} className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" aria-label={label}>
        {[0, 0.5, 1].map((guide) => {
          const x = padL + guide * innerW;
          return (
            <g key={guide}>
              <line x1={x} x2={x} y1={padT} y2={padT + items.length * rowH} stroke="#e6e9ef" strokeDasharray="3 3" />
              <text x={x} y={height - 2} textAnchor="middle" className="chart-tick">{guide}</text>
            </g>
          );
        })}
        {items.map((item, index) => {
          const y = padT + index * rowH;
          const barW = item.value == null ? 0 : Math.max(0, Math.min(1, item.value)) * innerW;
          return (
            <g key={item.key} role="img" aria-label={`${item.label} ${item.text}`} tabIndex={0} className="chart-point"
              onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}>
              <title>{`${item.label} ${item.text}`}</title>
              <text x={padL - 8} y={y + 16} textAnchor="end" className="chart-tick">{item.label}</text>
              {item.value == null
                ? <text x={padL + 4} y={y + 16} className="chart-tick">无数据</text>
                : <rect x={padL} y={y + 8} width={barW} height={8} rx="2" fill="#2f5bd3" />}
              <text x={width - 8} y={y + 16} textAnchor="end" className="chart-tick">{item.text}</text>
            </g>
          );
        })}
      </svg>
      {hover != null && items[hover] && (
        <div className="chart-tip" role="tooltip">{items[hover].label} {items[hover].text}</div>
      )}
    </div>
  );
}
