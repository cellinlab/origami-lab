import { useState } from 'react'
import { probeForce } from './probe.ts'
import model from './grip.json' with { type: 'json' }

import loads from './reactions.json' with { type: 'json' }

export function Grip({
  angle,
  picking = false,
  tilt,
}: {
  angle: number
  picking?: boolean
  tilt?: number
}) {
  const [load, choose] = useState(3)
  const [mass, setMass] = useState(65)
  const [caseId, setCase] = useState(1)
  const series = model.series[caseId]
  const cases = loads.cases.filter((c) => c.mu === series.mu)
  const sample = cases[load]
  const weight = mass * 0.15 ** 2 * 9.81
  const stroke = tilt === undefined ? null : probeForce(weight * sample.lift, tilt)
  const t = (angle / Math.PI) * model.intervals
  const i = Math.min(model.intervals - 1, Math.floor(t))
  const a = Math.PI / model.intervals
  // Interpolate feasible force vectors using the same sine weights as
  // gravity. The interpolated norm cap is an upper bound, not an optimum.
  const limit =
    (Math.sin((1 - t + i) * a) * series.curve[i] + Math.sin((t - i) * a) * series.curve[i + 1]) /
    Math.sin(a)
  const x = (s: number) => 8 + (264 * s) / model.intervals,
    y = (v: number) => 72 - 62 * v
  return (
    <div className="cell-load grip">
      <b>{stroke ? '推起时的托杆受力' : picking ? '托杆接力时的侧夹受力' : '翻面时要夹多紧'}</b>
      <p>
        假设纸张 {mass} g/m²
        {stroke ? '，托杆接触无摩擦。' : '，夹球与纸的摩擦系数为 ' + series.mu + '。'}
      </p>
      <input
        type="range"
        aria-label="纸张定量"
        min="40"
        max="120"
        step="5"
        value={mass}
        onChange={(e) => setMass(+e.target.value)}
      />
      {!stroke && (
        <div className="cell-faults">
          {model.series.map(({ mu }, j) => (
            <button key={mu} aria-pressed={caseId === j} onClick={() => setCase(j)}>
              μ = {mu}
            </button>
          ))}
        </div>
      )}
      {picking ? (
        <>
          <p>假设工具向上施力为纸重的 {sample.lift} 倍</p>
          <input
            type="range"
            aria-label="托杆竖直力与纸重之比"
            min="0"
            max={cases.length - 1}
            value={load}
            onChange={(e) => choose(+e.target.value)}
            aria-valuetext={sample.lift + ' 倍'}
          />
          {stroke ? (
            <>
              <p>
                纸面倾角 {tilt!.toFixed(2)}°。要保持向上 <b>{stroke.vertical.toFixed(2)} mN</b>
                ，球头需施加 <b>{stroke.normal.toFixed(2)} mN</b> 的法向力，产生{' '}
                <b>{stroke.lateral.toFixed(2)} mN</b> 的水平推力。
              </p>
              <small>按当前倾角分解假设载荷。未计折痕阻力、回弹和打滑，不能据此确定夹力。</small>
            </>
          ) : (
            <>
              <p>
                接力时保持纸形。托杆竖直力为 <b>{(weight * sample.lift).toFixed(2)} mN</b>
                ，两侧夹指还需共同抵消 <b>{(weight * sample.lateral).toFixed(2)} mN</b> 的水平推力。
              </p>
              <p>
                单个夹球的法向力上界从吸头承载时的 {(weight * sample.cup).toFixed(2)} mN
                变为托杆承载时的 {(weight * sample.probe).toFixed(2)} mN。
              </p>
              <small>
                只估算接力位的外力平衡。假设托杆接触无摩擦、后座竖直支撑，未求解实际提纸力。
              </small>
            </>
          )}
        </>
      ) : (
        <>
          <svg
            viewBox="0 0 280 91"
            role="img"
            aria-label="翻面过程静力可行解的单球法向力上界，横轴为翻面角度"
          >
            <path d="M8 72H272 M140 8V72" stroke="#d8dedc" fill="none" />
            <polyline
              points={series.curve.map((v, j) => x(j) + ',' + y(v)).join(' ')}
              fill="none"
              stroke="#16756c"
              strokeWidth={2.2}
            />
            <line
              x1={x(t)}
              x2={x(t)}
              y1={y(limit)}
              y2={72}
              stroke="#bb552e"
              strokeDasharray="3 2"
            />
            <circle cx={x(t)} cy={y(limit)} r={4} fill="#de5d32" />
            <g fill="#647572" fontSize={10}>
              <text x={7} y={86}>
                0°
              </text>
              <text x={131} y={86}>
                90°
              </text>
              <text x={251} y={86}>
                180°
              </text>
            </g>
          </svg>
          <p>
            转到 {((angle * 180) / Math.PI).toFixed(0)}° 时，每个球头的法向力上界为{' '}
            <b>{(weight * limit).toFixed(2)} mN</b>。全程峰值约为{' '}
            {(series.lower * weight).toFixed(2)} 至 {(series.upper * weight).toFixed(2)} mN。
          </p>
          <small>
            仅计算翻面时保持纸形、平衡自重所需的夹力。未计弯折、加速和纸层滑移。参数为假设值。
          </small>
        </>
      )}
    </div>
  )
}
