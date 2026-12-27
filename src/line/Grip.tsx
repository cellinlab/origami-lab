import { useState } from 'react'
import model from './grip.json' with { type: 'json' }

export function Grip({ angle }: { angle: number }) {
  const [mass, setMass] = useState(65)
  const [caseId, setCase] = useState(1)
  const series = model.series[caseId]
  const weight = mass * 0.15 ** 2 * 9.81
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
      <b>翻面时要夹多紧</b>
      <p>
        假设纸张 {mass} g/m²，球头与纸的摩擦系数为 {series.mu}。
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
      <div className="cell-faults">
        {model.series.map(({ mu }, j) => (
          <button key={mu} aria-pressed={caseId === j} onClick={() => setCase(j)}>
            μ = {mu}
          </button>
        ))}
      </div>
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
        <line x1={x(t)} x2={x(t)} y1={y(limit)} y2={72} stroke="#bb552e" strokeDasharray="3 2" />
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
        <b>{(weight * limit).toFixed(2)} mN</b>。全程峰值约为 {(series.lower * weight).toFixed(2)}{' '}
        至 {(series.upper * weight).toFixed(2)} mN。
      </p>
      <small>
        仅计算翻面时保持纸形、平衡自重所需的夹力。未计弯折、加速和纸层滑移。参数为假设值。
      </small>
    </div>
  )
}
