import { useState } from "react";
import { useElementWidth } from "../../components/useElementWidth";
import type { OverviewData } from "./fixtures";

/** Daily observations connect directly, without smoothing or changing the data. */
export function DailyQuestionsChart({ data }: { data: OverviewData["dailyQuestions"] }) {
  const [active, setActive] = useState<number | null>(null);
  const { ref, width } = useElementWidth(720);
  const height = width < 480 ? 220 : 248, right = 20, top = 24, bottom = 32;
  const largest = Math.max(1, ...data.map((day) => day.count));
  const step = largest > 40 ? Math.ceil(largest / 40) * 10 : Math.max(1, Math.ceil(largest / 4));
  const max = step * 4;
  const left = Math.max(36, String(max).length * 7 + 12);
  const innerWidth = width - left - right;
  const innerHeight = height - top - bottom;
  const points = data.map((day, index) => ({
    ...day,
    x: data.length === 1 ? left + innerWidth / 2 : left + index * innerWidth / Math.max(1, data.length - 1),
    y: top + innerHeight * (1 - day.count / max),
  }));
  const line = points.map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`).join(" ");
  const first = points[0], last = points.at(-1);
  if (!first || !last) return <div className="overview-chart-empty">暂无问答数据</div>;

  return (
    <div ref={ref} className="chart daily-trend">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" aria-label="近 7 日问答量">
        {Array.from({ length: 5 }, (_, index) => {
          const y = top + innerHeight * (1 - index / 4);
          return <g key={index}>
            <line x1={left} x2={width - right} y1={y} y2={y} stroke="var(--zk-line, #e2e5e9)" strokeDasharray={index ? "3 5" : undefined} />
            <text x={left - 12} y={y + 4} textAnchor="end" className="chart-tick">{index * step}</text>
          </g>;
        })}
        <path d={`${line} L${last.x},${height - bottom} L${first.x},${height - bottom} Z`} fill="var(--zk-accent, #2f5bd3)" opacity="0.05" />
        <path d={line} fill="none" stroke="var(--zk-accent, #2f5bd3)" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((point, index) => (
          <g key={point.day} role="img" aria-label={`${point.day} 问答 ${point.count} 次`} tabIndex={0}
            onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}>
            <title>{`${point.day} 问答 ${point.count} 次`}</title>
            <circle cx={point.x} cy={point.y} r="20" fill="transparent" />
            <circle cx={point.x} cy={point.y} r={active === index ? 5 : 4} fill={index === points.length - 1 ? "var(--zk-accent, #2f5bd3)" : "#fff"} stroke="var(--zk-accent, #2f5bd3)" strokeWidth="2" />
            <text x={point.x} y={height - 8} textAnchor="middle" className="chart-tick">{point.day}</text>
          </g>
        ))}
      </svg>
      {active !== null && points[active] && <div className="chart-tip" role="tooltip">{points[active].day} · {points[active].count} 次</div>}
    </div>
  );
}
