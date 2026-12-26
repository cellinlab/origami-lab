import { useState } from 'react'
import results from './beak.json' with { type: 'json' }

const {
  beak: { before, after },
  headings,
} = results[0]
const first = before.start - 1
const last = first + after.curve.length - 1
const colors = ['#a65435', '#136d69']

export function BeakMotion({
  index,
  replay,
  seek,
}: {
  index: number
  replay: (k: number) => void
  seek: (k: number) => void
}) {
  const [channel, choose] = useState(0)
  const unit = channel === 0 ? '°' : ' mm'
  const curves = [before, after].map(({ curve }) => curve.map((pair) => pair[channel]))
  const lo = Math.floor(Math.min(...curves.flat())),
    hi = Math.ceil(Math.max(...curves.flat()))
  const x = (k: number) => 6 + (288 * k) / (last - first)
  const y = (v: number) => 67 - (60 * (v - lo)) / (hi - lo)
  const k = Math.round(index) - first
  return (
    <section className="comparison">
      <h3>
        喙尖收拢
        <button className="measure-toggle" onClick={() => replay(first)}>
          回放最后 48 段
        </button>
      </h3>
      <div className="body-line">
        {['喙颈投影夹角', '距目标位置'].map((s, j) => (
          <button key={s} aria-pressed={channel === j} onClick={() => choose(j)}>
            {s}
          </button>
        ))}
      </div>
      <svg
        viewBox="0 0 300 74"
        role="img"
        aria-label="第 79 至 127 帧的喙尖轨迹对比"
        style={{ cursor: 'crosshair' }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const i = (((e.clientX - r.left) * 300) / r.width - 6) / 288
          seek(first + Math.round(Math.min(1, Math.max(0, i)) * (last - first)))
        }}
      >
        <path d="M6 67H294" stroke="#dedbd2" />
        {k >= 0 && <path d={'M' + x(k) + ' 0 V74'} stroke="#797469" strokeDasharray="2 2" />}
        {curves.map((curve, j) => (
          <g key={j}>
            <polyline
              fill="none"
              stroke={colors[j]}
              strokeWidth="2"
              points={curve.map((v, i) => [x(i), y(v)].join(',')).join(' ')}
            />
            {k >= 0 && <circle fill={colors[j]} cx={x(k)} cy={y(curve[k])} r="3" />}
          </g>
        ))}
      </svg>
      <div className="body-line">
        <small>{k < 0 ? '第 79 帧起' : '第 ' + (first + k + 1) + ' 帧'}</small>
        {curves.map((curve, j) => (
          <b key={j} style={{ color: colors[j] }}>
            {j ? '修正后' : '原轨迹'} {k >= 0 ? curve[k].toFixed(2) + unit : ''}
          </b>
        ))}
      </div>
      <p>
        末段最大逐帧回摆从 {before.back.toFixed(2)}° 降至 {after.back.toFixed(2)}
        °。终点夹角仍比教程小 {(headings[4].relative - headings[2].relative).toFixed(1)}°。
      </p>
      <button className="measure-toggle" onClick={() => seek(before.worst - 1)}>
        定位原回摆前一帧
      </button>
    </section>
  )
}
