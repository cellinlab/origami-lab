import {
  type Node,
  foldStation as f,
  crests,
  labels,
  bearing,
  profile,
  sense,
  program,
} from './leaf.ts'
import { leafLoad, holdingThreshold } from './leafLoad.ts'
import { Play } from 'lucide-react'
function CrossSection({ q }: { q: Node }) {
  const s = sense(q)
  const data = Array.from({ length: 151 }, (_, i) => {
    const { y, z } = profile(q.angle, (i - 75) * 0.16)
    return [135 + y * 9, 69 - s * z * 9]
  })
  const pts = data.map((p) => p.join(',')).join(' ')
  return (
    <svg viewBox="0 0 270 138" role="img" aria-label="折线中面局部截面">
      <path d="M10 69h250M135 8v122" stroke="#bccbc6" strokeDasharray="3 4" />
      <polyline points={pts} fill="none" stroke="#b85325" strokeWidth="2.6" />
      <circle cx={data[75][0]} cy={data[75][1]} r="4" fill="#05675f" />
      <path d="M16 118v6m0-3h36m0-3v6" stroke="#324948" />
      <text x="58" y="125" fontSize="11" fill="#324948">
        4 mm
      </text>
      <text x="14" y="17" fill="#52615e" fontSize="11">
        折线截面 · 中心标记
      </text>
    </svg>
  )
}

export function LeafPanel({
  q,
  select,
  pressure,
  change,
}: {
  pressure: number
  change: (p: number) => void
  q: Node
  select: (at: number, play?: boolean) => void
}) {
  const required = q.leaves
    ? Math.max(
        ...[-1, 1].flatMap((moment) => leafLoad(q, moment, pressure).map((p) => p.minPressure)),
      )
    : 0
  const pin = bearing(q, 1)
  const fold = q.angle > 0
  return (
    <div className="line-scoring">
      <div className="line-list">
        {labels.map((label, i) => (
          <button key={label} aria-pressed={q.fold === i && fold} onClick={() => select(crests[i])}>
            {label}
            <small>0{i + 2}</small>
          </button>
        ))}
      </div>
      <div className="leaf-run">
        <button onClick={() => select(0, true)}>
          <Play size={15} />
          从取纸播放
        </button>
        <button onClick={() => select(program.findIndex((n) => n.turn > 0) - 0.5)}>查看换面</button>
        <button onClick={() => select(program.length - 5)}>回盘</button>
      </div>
      <div className="leaf-holds">
        {['托盘', '转位吸盘', '双吸板'].map((name, i) => (
          <span key={name} data-on={[q.tray, q.cup, q.leaves][i]}>
            {name}
          </span>
        ))}
      </div>
      <dl>
        <div>
          <dt>弯折角</dt>
          <dd>{((q.angle * sense(q) * 180) / Math.PI).toFixed(1)}°</dd>
        </div>
        <div>
          <dt>动轴 Y</dt>
          <dd>
            {pin.y.toFixed(1)} <small>mm</small>
          </dd>
        </div>
        <div>
          <dt>动轴 Z</dt>
          <dd>
            {pin.z.toFixed(1)} <small>mm</small>
          </dd>
        </div>
      </dl>
      {q.leaves && (
        <div className="cell-load">
          <label>
            假设压差　<b>{pressure.toFixed(1)} kPa</b>
            <input
              aria-label="假设压差"
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={pressure}
              onChange={(e) => change(+e.target.value)}
            />
          </label>
          <strong>
            {pressure < holdingThreshold() ? '暂停 · 全程吸附余量不足' : '静力试算有余量'}
          </strong>
          <p>
            按 ±1 mN·m 阻力矩、摩擦系数 0.30 和 65 g/m² 纸，当前至少需 {required.toFixed(3)}{' '}
            kPa。全角度放行线 {holdingThreshold().toFixed(3)} kPa，未测漏气和实际折力。
          </p>
        </div>
      )}
      {fold && (
        <div className="leaf-section">
          <CrossSection q={q} />
          <p>
            表层伸缩上界 {((((q.angle / Math.PI) * f.gauge) / (2 * f.radius)) * 100).toFixed(2)}%。
            {q.angle === Math.PI
              ? '两页平行，净距 ' + (2 * f.radius - f.gauge).toFixed(3) + ' mm，尚未压紧。'
              : '圆弧随折角变化，线宽为显示放大。'}
          </p>
        </div>
      )}
    </div>
  )
}
