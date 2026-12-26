import { useMemo } from 'react'
import { materialTrace } from './trace.ts'
import type { Motion, Step } from './body.ts'
import type fan from './fan.json' with { type: 'json' }

export function TraceView({
  motion,
  report,
  step,
  locate,
  peak,
}: {
  motion: Motion
  report: (typeof fan)[number]
  step: Step
  locate: () => void
  peak: () => void
}) {
  const { crease, bulk } = report
  const { lines, bend, stretch, separation } = useMemo(
    () =>
      materialTrace(
        { faces: motion.faces, u: motion.sample(0).u },
        step,
        crease.edge,
        bulk.peakTet,
      ),
    [motion, step, crease, bulk],
  )
  return (
    <details className="trace">
      <summary>在原纸上找这两处变形</summary>
      <svg
        viewBox="-117 -113 234 226"
        role="img"
        aria-label="原纸标记，红圈为最急折边中点，蓝点为最大伸长单元重心"
      >
        <g transform="scale(1,-1)">
          <path
            d="M0 106.066L106.066 0L0 -106.066L-106.066 0Z"
            fill="#fffdfa"
            stroke="#504b42"
            strokeWidth=".9"
          />
          {lines.map(({ line: { start: a, end: b }, first }, i) => (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={first <= 5 ? '#87796e' : '#d5c9bb'}
              strokeWidth=".7"
            />
          ))}
          {[bend, stretch].map(({ nearest: { line: l } }, i) => (
            <line
              key={i}
              x1={l.start.x}
              y1={l.start.y}
              x2={l.end.x}
              y2={l.end.y}
              stroke={i === 0 ? '#d92313' : '#116c91'}
              strokeWidth="1.3"
            />
          ))}
          <circle
            cx={bend.point.x}
            cy={bend.point.y}
            r="3.1"
            stroke="#d92313"
            strokeWidth="1.6"
            fill="white"
          />
          <circle
            cx={stretch.point.x}
            cy={stretch.point.y}
            r="2.6"
            stroke="white"
            strokeWidth=".8"
            fill="#116c91"
          />
        </g>
      </svg>
      {[bend, stretch].map(({ nearest }, i) => (
        <div className="body-line" key={i}>
          <button
            className="measure-toggle"
            style={{ marginLeft: 0, color: i === 0 ? '#bd271b' : '#116c91' }}
            onClick={i === 0 ? locate : peak}
          >
            {i === 0 ? '○ 最急折边' : '● 最大伸长'}
          </button>
          <small>
            距第 {nearest.first} 步折线 {nearest.distance.toFixed(2)} mm
          </small>
        </div>
      ))}
      <p>
        两处标记在原纸上相距 {separation.toFixed(2)}{' '}
        mm。彩线是最近的教程折线，编号取首次观察到弯折的步骤。相邻不能证明因果。
      </p>
    </details>
  )
}
