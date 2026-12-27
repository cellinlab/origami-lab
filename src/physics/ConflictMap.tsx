import { useMemo, useState } from 'react'
import type { Vector3 } from 'three'
import type order from './directorOrder.json' with { type: 'json' }

type Conflict = (typeof order)[number]['pairs']['conflict']
type Props = { u: Vector3[]; conflict: Conflict; locate: (id: number) => void }
// Work in undeformed material coordinates, independent of the view camera.
export function ConflictMap({ u, conflict, locate }: Props) {
  const { ids, compressed, worst, milli } = conflict
  const [active, setActive] = useState(worst)
  const index = ids.indexOf(active)
  const paths = useMemo(
    () =>
      [ids, compressed].map((set) =>
        set.map((i) => 'M' + u[i].x.toFixed(3) + ' ' + (-u[i].y).toFixed(3) + 'h.01').join(''),
      ),
    [u, ids, compressed],
  )
  const x = u[active].x,
    y = u[active].y
  const choose = (id: number) => {
    setActive(id)
    locate(id)
  }
  return (
    <details>
      <summary>哪些折角限制了纸厚？</summary>
      <p>
        保留中面和标称厚度时，至少 {ids.length} 处折角会迫使正反面间距全程越线。即使允许厚度压缩
        2%，仍有 {compressed.length} 处，图中用红点标出。
      </p>
      <svg
        viewBox="-118 -118 236 236"
        role="img"
        aria-label="原纸上因相邻纸面转角过大而冲突的点位，点选可定位到三维纸面"
        style={{ cursor: 'crosshair' }}
        onClick={(e) => {
          const transform = e.currentTarget.getScreenCTM()
          if (!transform) return
          const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse())
          const dist = (i: number) => (u[i].x - q.x) ** 2 + (u[i].y + q.y) ** 2
          choose(ids.reduce((a, b) => (dist(a) < dist(b) ? a : b)))
        }}
      >
        <path d="M0 -106.066L106.066 0L0 106.066L-106.066 0Z" fill="#fffdfa" stroke="#544d47" />
        {paths.map((d, i) => (
          <path
            key={i}
            d={d}
            stroke={i ? '#ba331d' : '#b5853a'}
            strokeLinecap="round"
            strokeWidth="1.75"
          />
        ))}
        <circle cx={x} cy={-y} r="4.3" fill="none" stroke="#105e8c" strokeWidth="1.6" />
      </svg>
      <small>
        点选原纸或拖动滑块查看三维位置。蓝圈位于 ({x.toFixed(2)}, {y.toFixed(2)}) mm。
      </small>
      <input
        aria-label="选择折角冲突点"
        type="range"
        min={1}
        max={ids.length}
        style={{ width: '100%', display: 'block', margin: '10px 0' }}
        value={index + 1}
        onChange={(e) => choose(ids[Number(e.target.value) - 1])}
      />
      <div className="body-line">
        <button onClick={() => choose(worst)}>定位最严限制</button>
        <b>蓝圈处 ≥ {(milli[index] / 1000).toFixed(3)} 倍</b>
      </div>
      <small>倍数按标称厚度计算，表示蓝圈处相邻纸面夹角对正反面点距的最低要求。</small>
    </details>
  )
}
