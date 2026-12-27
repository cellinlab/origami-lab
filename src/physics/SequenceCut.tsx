import { feedB, pressing, sampleA, windowB } from './sequence.ts'
import { knots } from './feed.ts'
import { gauge } from './prefold.ts'
import report from './feed.json' with { type: 'json' }

export function section(step: number, slip: boolean) {
  const { map, scale } = pressing(step)
  const points = (z: number, b: number) => map({ a: sampleA, b, z })
  const layers = Array.from({ length: 8 }, (_, i) => {
    const z = (3.5 - i) * report.pitch
    const edge = Array.from({ length: 201 }, (_, j) => windowB * (j / 100 - 1))
    return [
      ...edge.map((b) => points(z + gauge / 2, b)),
      ...edge.reverse().map((b) => points(z - gauge / 2, b)),
    ]
  })
  const pins = [1, -1].map((sign) => {
    // At full bend place a mark on each extreme ply at b=0.3.
    // Track the same original label during tightening.
    let lo = 0,
      hi = windowB
    for (let i = 0; i < 45; i++) {
      const mid = (lo + hi) / 2
      if (feedB(sampleA, mid, sign, slip ? scale : 1) > 0.3) hi = mid
      else lo = mid
    }
    const b = (lo + hi) / 2
    return { ...points(sign * 3.5 * report.pitch, b), b, sign }
  })
  return { layers, pins }
}
export function SequenceCut({ step, slip }: { step: number; slip: boolean }) {
  const { layers, pins } = section(step, slip)
  const points = layers.flat()
  const y = points.map((p) => p.y),
    z = points.map((p) => p.z)
  const xmin = Math.min(...y),
    xmax = Math.max(...y),
    zmin = Math.min(...z),
    zmax = Math.max(...z)
  const scale = Math.min(580 / (xmax - xmin), 354 / (zmax - zmin))
  const px = (y: number) => 320 + scale * (y - 0.5 * (xmin + xmax))
  const py = (z: number) => 206 - scale * (z - 0.5 * (zmin + zmax))
  return (
    <div className="wrap-section seq-section">
      <svg viewBox="0 0 640 450" role="img" aria-label="八层局部截面，等比例绘制真实纸厚">
        {layers.map((poly, i) => (
          <polygon
            key={i}
            fill={i === 0 ? '#ef982f' : i === 7 ? '#285f90' : i % 2 ? '#17695e' : '#48a097'}
            points={poly.map((v) => px(v.y) + ',' + py(v.z)).join(' ')}
          />
        ))}
        {step >= knots &&
          pins.map((pin) => (
            <circle
              key={pin.sign}
              cx={px(pin.y)}
              cy={py(pin.z)}
              r="4.5"
              fill="white"
              stroke="#222"
              strokeWidth="1.7"
            />
          ))}
        <path
          d={'M28 416v8m0 -4h' + scale * 0.25 + 'm0 -4v8'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <text x={38 + scale * 0.25} y="425" fontSize="14" fill="currentColor">
          0.25 mm
        </text>
      </svg>
      <small>
        {step >= knots
          ? '白点跟随压紧前的两个原纸位置 · 橙色在内，蓝色在外'
          : '沿斜折轴垂直剖开 · 只显示中间 2.72 mm'}
      </small>
    </div>
  )
}
