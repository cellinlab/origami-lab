import { useState } from 'react'
import type { Vector3 } from 'three'
import type { Motion, Step } from './body.ts'
import type rounds from './rounds.json'

const pct = (v: number) => (v / 15.975).toFixed(2) + '%'
type Data = (typeof rounds)[number]['refinement']
export function Refinement({
  step,
  data,
  index,
  seek,
  motion,
  p,
  locate,
}: {
  step: Step
  data: Data
  index: number
  seek: (k: number) => void
  motion: Motion
  p: Vector3[]
  locate: (i: number) => void
}) {
  const { risk, cutoffs, high, bends, insets } = data
  const [choice, select] = useState(0)
  const [limit, setLimit] = useState(2)
  const maximum = Math.max(...high.flat())
  const k = Math.round(index),
    scale = (v: number) => 63 - (57 * v) / maximum
  const above = high.map((v) => v[1])
  const peak = above.indexOf(Math.max(...above))
  const x = (i: number) => 4 + (292 * i) / (high.length - 1)
  const old = high[k][0],
    current = high[k][1]
  // The first seven inserted points are the cross section of bend zero.
  const first = motion.n - 3 * insets - 7 * (bends - choice)
  const mid = (i: number) => p[i].clone().lerp(p[i + motion.n], 0.5)
  const a = mid(first),
    b = mid(first + 6)
  const edge = b.clone().sub(a).normalize()
  const up = p[first + 3].clone().sub(p[first + 3 + motion.n])
  up.addScaledVector(edge, -up.dot(edge)).normalize()
  const center = a.clone().lerp(b, 0.5)
  const length = a.distanceTo(b)
  const project = (pos: Vector3) => {
    const d = pos.clone().sub(center)
    return [150 + (264 * d.dot(edge)) / length, 68 - (264 * d.dot(up)) / length].join(',')
  }
  const line = (offset: number) =>
    Array.from({ length: 7 }, (_, i) => project(p[first + i + offset]))
  const marks = Array.from({ length: 7 }, (_, i) => mid(first + i))
  const distance = marks.slice(1).reduce((sum, v, i) => sum + v.distanceTo(marks[i]), 0)
  return (
    <section className="comparison">
      <h3>
        局部弯曲实验
        <a className="measure-toggle" href={'?mode=path&step=' + step}>
          查看原轨迹
        </a>
      </h3>
      <p>主变形超过 25% 的单元占原纸体积的比例</p>
      <svg viewBox="0 0 300 70" role="img" aria-label="各关键帧内部变形超限体积占比的前后对照">
        <path d="M4 63H296" stroke="#d2cfc7" />
        {[0, 1].map((j) => (
          <polyline
            key={j}
            fill="none"
            points={high.map((row, i) => [x(i), scale(row[j])].join(',')).join(' ')}
            stroke={j ? '#136d69' : '#a65435'}
            strokeWidth="2"
          />
        ))}
        <path d={'M' + x(k) + ' 0 V66'} stroke="#242321" strokeDasharray="2 2" />
        {[0, 1].map((j) => (
          <circle key={j} cx={x(k)} cy={scale(high[k][j])} r="3" fill={j ? '#136d69' : '#a65435'} />
        ))}
      </svg>
      <div className="body-line">
        <small>第 {k + 1} 帧</small>
        <b style={{ color: '#a65435' }}>原 {pct(old)}</b>
        <b style={{ color: '#136d69' }}>现 {pct(current)}</b>
      </div>
      <button className="measure-toggle" onClick={() => seek(peak)}>
        跳至改动后超限占比最高的一帧
      </button>
      <details>
        <summary>检查帧间变形</summary>
        <p>每段内可能超过筛查线的单元全部计入。下表取各段体积占比上界的最大值。</p>
        <div className="body-line">
          筛查线
          {cutoffs.map((v, i) => (
            <button aria-pressed={i === limit} key={v} onClick={() => setLimit(i)}>
              {Math.round(v * 100)}%
            </button>
          ))}
        </div>
        <div className="body-line">
          原轨迹 → 现轨迹
          <b>
            {pct(risk.before[limit])} → {pct(risk.after[limit])}
          </b>
        </div>
        <small>筛查线用于比较网格，纸张的破坏阈值尚未实测。</small>
      </details>
      <details>
        <summary>查看 {bends} 处弯曲带</summary>
        <p>选一处查看两层表皮与中面的投影。黑点是同一条材料线上的 7 个网格节点。</p>
        <svg
          viewBox="0 0 300 136"
          role="img"
          aria-label="弯曲带中线和两面沿弦向及厚度方向的等比例投影"
        >
          <polygon
            points={line(0).concat(line(motion.n).reverse()).join(' ')}
            fill="#85c9ba"
            stroke="#106961"
            strokeWidth="1.4"
          />
          <polyline
            points={marks.map(project).join(' ')}
            fill="none"
            stroke="#242321"
            strokeDasharray="3 2"
          />
          {marks.map((m, i) => {
            const [cx, cy] = project(m).split(',')
            return <circle key={i} cx={cx} cy={cy} r="2" fill="#242321" />
          })}
        </svg>
        <label>
          第 {choice + 1} 处
          <input
            type="range"
            aria-label="选择弯曲带"
            min="0"
            max={bends - 1}
            value={choice}
            onChange={(e) => {
              const k = +e.target.value
              select(k)
              locate(first + 7 * (k - choice) + 3)
            }}
          />
        </label>
        <div className="body-line">
          中线折线长<b>{distance.toFixed(4)} mm</b>
        </div>
        <button className="measure-toggle" onClick={() => locate(first + 3)}>
          在纸上跟随这一处
        </button>
        <p>青色表示局部细分的区域。急折处仍可能超限。点重置视角可退出跟随。</p>
      </details>
    </section>
  )
}
