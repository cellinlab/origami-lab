import { Vector3 } from 'three'
import type { Step } from './body.ts'
import { bendAngle } from './HistoryView.tsx'
import history from './history.json' with { type: 'json' }
import report from './joint.json' with { type: 'json' }
import directorReport from './directors.json' with { type: 'json' }
import joined from './join.json' with { type: 'json' }
import baseline from './fan.json' with { type: 'json' }

type Props = {
  fitted: boolean
  step: Step
  index: number
  mid: (id: number) => Vector3
  locate: (edge: number[]) => void
  sharpest: () => void
  peak: () => void
}

export function JoinView({ fitted, step, index, mid, locate, sharpest, peak }: Props) {
  const patch = history.find((r) => r.step === step)!
  const { original, before, after } = report.find((r) => r.step === step)!
  const [prior, current] = [baseline, fitted ? directorReport : joined].map((set) =>
    set.find((r) => r.step === step)!,
  )
  const points = fitted
    ? directorReport.find((r) => r.step === step)!.directors.points
    : after.points
  const k = Math.min(Math.floor(index), original.length - 2)
  // Interpolate the original coordinates, never the reported angles.
  const old = bendAngle(patch, (id) => {
    const j = 3 * patch.ids.indexOf(id)
    return new Vector3()
      .fromArray(original[k], j)
      .lerp(new Vector3().fromArray(original[k + 1], j), index - k)
  })
  const angle = bendAngle(patch, mid)
  const plots = [
    { label: '修正前', degrees: old, color: '#a65435' },
    { label: '接回整纸', degrees: angle, color: '#136d69' },
  ]
  return (
    <section className="comparison">
      <h3>
        同一条共边的转角
        <button className="measure-toggle" onClick={() => locate(patch.edge)}>
          定位共边
        </button>
      </h3>
      <svg role="img" aria-label="同一时刻修正前后两片纸面法向的夹角" viewBox="0 0 300 99">
        <path d="M150 12V87" stroke="#dfdbd1" />
        {plots.map(({ label, degrees, color }, i) => {
          const t = (degrees * Math.PI) / 180
          return (
            <g key={label} transform={'translate(' + (68 + i * 150) + ' 43)'} fill={color}>
              <path
                d={'M32 0H0L' + 32 * Math.cos(t) + ' ' + -32 * Math.sin(t)}
                stroke={color}
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={'M17 0A17 17 0 0 0 ' + 17 * Math.cos(t) + ' ' + -17 * Math.sin(t)}
                fill="none"
                stroke={color}
                strokeWidth="1"
              />
              <circle r="2.6" />
              <text x="6" y="23" textAnchor="middle" fontSize="15" fontWeight="600">
                {degrees.toFixed(2)}°
              </text>
              <text x="6" y="41" textAnchor="middle" fontSize="11">
                {label}
              </text>
            </g>
          )
        })}
      </svg>
      <small>拖动进度条，同步对照两面法向。教程中这里是同一片平面，目标为 0°。</small>
      <div className="body-line">
        整段转角范围
        <b>
          {(Math.floor(100 * after.min) / 100).toFixed(2)}° –{' '}
          {(Math.ceil(100 * after.max) / 100).toFixed(2)}°
        </b>
      </div>
      <div className="body-line">
        整纸最大点距
        <b>
          {before.points.peak.max.toFixed(4)} → {points.peak.max.toFixed(4)} mm
        </b>
      </div>
      <div className="body-line">
        四面体最大伸长比
        <b className="body-risk">
          {prior.bulk.max.toFixed(3)} → {current.bulk.max.toFixed(3)}
        </b>
      </div>
      <p>
        这块纸的急弯变缓了。另一条边全程至少弯了 {(Math.floor(100 * after.forced) / 100).toFixed(2)}
        °，纸厚与变形仍然超限。
      </p>
      <div className="body-line">
        <button onClick={() => locate(after.edge)}>另一处急弯</button>
        <button onClick={sharpest}>最急折痕</button>
        <button onClick={peak}>最大伸长</button>
      </div>
      <a
        className="measure-toggle"
        href={'?mode=round&step=' + step + '&time=' + index / (current.count - 1)}
      >
        对照修正前的整纸
      </a>
    </section>
  )
}
