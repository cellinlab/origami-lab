import { useMemo } from 'react'
import type { Vector3 } from 'three'
import { fibers } from './fibers.ts'
import { gauge, screen } from './prefold.ts'
import type { Track } from './path.ts'

type Props = { track: Track; p: Vector3[]; locate: (id: number, t: number) => void }
export function FiberView({ track, p, locate }: Props) {
  const n = p.length / 2
  const { fixed, peak, always } = useMemo(() => fibers(track.series, n), [track, n])
  const distance = p[fixed.i].distanceTo(p[n + fixed.i])
  const fmt = (v: number) => v.toFixed(4) + ' mm'
  return (
    <section className="comparison">
      <h3>
        同一处纸的正反两面
        <button className="measure-toggle" onClick={() => locate(fixed.i, fixed.lowTime)}>
          定位最短时刻
        </button>
      </h3>
      <div className="body-line">
        <small>当前点距</small>
        <b className="body-risk">{fmt(distance)}</b>
      </div>
      <svg viewBox="0 0 300 48" role="img" aria-label="同一对材料点当前距离和原纸厚度对照">
        <path d={'M8 11h' + gauge * 1400} stroke="#136d69" strokeWidth="6" />
        <path d={'M8 32h' + distance * 1400} stroke="#cf311a" strokeWidth="6" />
        <path d={'M' + (8 + gauge * 1400) + ' 3v40'} stroke="#494438" strokeDasharray="2 2" />
        <text x="118" y="15" fontSize="12" fill="#136d69">
          原纸 {gauge} mm
        </text>
        <text x={17 + distance * 1400} y="36" fontSize="12" fill="#a62d1c">
          {(distance / gauge).toFixed(2)} 倍
        </text>
      </svg>
      <p>
        固定追踪一对材料点。整个动作中，它们最近也有 {fmt(fixed.min)}
        。即使纸内连线弯曲，沿线的最大伸长比至少约为 {(fixed.min / gauge).toFixed(2)}。
      </p>
      <details>
        <summary>换一种网格能解决吗？</summary>
        <p>
          这里直接量两端距离。{n.toLocaleString('en')} 对中有 {always.toLocaleString('en')}{' '}
          对在所有时刻都超过 2% 筛查线。采样密度不均，点数比例不代表面积。
        </p>
        <p>
          全纸最大点距 {fmt(peak.max)}。若要满足伸长限制，这对点中至少一端须挪动{' '}
          {Math.floor(((peak.max - (1 + screen) * gauge) / 2) * 1000) / 1000}{' '}
          mm。定位最大值时，蓝线标出另一对点，上方读数始终追踪原来那一对。
        </p>
        <button className="measure-toggle" onClick={() => locate(peak.i, peak.highTime)}>
          定位全纸最大点距
        </button>
      </details>
    </section>
  )
}
