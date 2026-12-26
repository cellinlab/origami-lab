import type { Step } from './body.ts'
import envelope from './envelopes.json' with { type: 'json' }
import fan from './fan.json' with { type: 'json' }
import rounds from './rounds.json' with { type: 'json' }
import beak from './beak.json' with { type: 'json' }

export function FanMotion({
  step,
  index,
  seek,
  locate,
}: {
  step: Step
  index: number
  seek: (index: number) => void
  locate: () => void
}) {
  const { before, after } = envelope.find((v) => v.step === step)!
  const old = step === 9 ? rounds.find((v) => v.step === 9)! : beak[0]
  const current = fan.find((v) => v.step === step)!
  const n = after.curve.length
  const i = Math.min(n - 1, Math.floor(index + 1e-8))
  const x = (k: number) => 6 + (288 * k) / (n - 1)
  const y = (angle: number) => 66 - (angle - 90) * 1.18
  const colors = ['#a65435', '#136d69']
  const j = step === 9 ? 3 : 2
  return (
    <section className="comparison">
      <h3>
        急折处的转角
        <button className="measure-toggle" onClick={locate}>
          定位最急折痕
        </button>
      </h3>
      <div className="body-line">
        <small>全程上界</small>
        <b>
          {before.peak.toFixed(1)}° → {after.peak.toFixed(1)}°
        </b>
      </div>
      <div className="body-line">
        <small>上界超过 {after.thresholds[j]}° 的折边</small>
        <b>
          {before.above[j]} → {after.above[j]} 条
        </b>
      </div>
      <details>
        <summary>逐段对比</summary>
        <p>每段取整张纸上所有相邻面转角的上界。点图定位该段起点。</p>
        <svg
          viewBox="0 0 300 74"
          role="img"
          aria-label="各区间转角上界"
          style={{ cursor: 'crosshair' }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const u = (((e.clientX - r.left) * 300) / r.width - 6) / 288
            seek(Math.round(Math.min(1, Math.max(0, u)) * (n - 1)))
          }}
        >
          <path d="M6 66H294" stroke="#dedbd2" />
          <path d={'M' + x(i) + ' 0 V74'} stroke="#797469" strokeDasharray="2 2" />
          {[before, after].map(({ curve }, j) => (
            <g key={j}>
              <polyline
                fill="none"
                stroke={colors[j]}
                strokeWidth="2"
                points={curve.map((v, k) => [x(k), y(v)].join(',')).join(' ')}
              />
              <circle fill={colors[j]} cx={x(i)} cy={y(curve[i])} r="3" />
            </g>
          ))}
        </svg>
        <div className="body-line">
          <small>第 {i + 1} 段</small>
          <b style={{ color: colors[0] }}>原 {before.curve[i].toFixed(2)}°</b>
          <b style={{ color: colors[1] }}>现 {after.curve[i].toFixed(2)}°</b>
        </div>
        <div className="body-line">
          <small>全程最大厚度投影</small>
          <b>
            {old.sweep.gauge[1].toFixed(3)} → {current.sweep.gauge[1].toFixed(3)} mm
          </b>
        </div>
        <p>
          这次调整了 {current.fan.nodes} 个网格点。最急折痕附近仍有过度增厚。纸厚标称值为 0.071 mm。
        </p>
        <a className="measure-toggle" href={'?mode=round&step=' + step + '&before=2'}>
          查看调整前的实体
        </a>
      </details>
    </section>
  )
}
