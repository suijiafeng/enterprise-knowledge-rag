/** 保留「知」字笔画，使用单色标志。 */
const STROKES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[21, 8], [12, 27]],
  [[14, 25], [47, 25]],
  [[5, 47], [53, 47]],
  [[30, 9], [30, 47], [9, 89]],
  [[32, 56], [51, 86]],
  [[62, 31], [62, 80]],
  [[62, 31], [93, 31], [93, 77]],
  [[62, 75], [93, 75]],
];

export function BrandMark() {
  return (
    <svg className="zk-mark" viewBox="-4 -4 108 108" aria-hidden="true" focusable="false">
      <g className="zk-mark-lines">
        {STROKES.map((s, i) => (
          <path key={i} d={"M" + s.map(([x, y]) => `${x} ${y}`).join(" L")} />
        ))}
      </g>
    </svg>
  );
}
