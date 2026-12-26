import { useMemo, useState } from 'react'
import { available, strip } from './strip.ts'
import type { Motion } from './body.ts'
import type { Vector3 } from 'three'

export function StripView({
  crease,
  faces,
  u,
}: {
  crease: { edge: number[]; angle: number }
  faces: Motion['faces']
  u: Vector3[]
}) {
  const span = useMemo(() => available(faces, u, crease.edge), [faces, u, crease])
  const [t, setT] = useState(1)
  const { width, h, radius, map } = strip(crease.angle)
  const coords = (z: number) =>
    Array.from({ length: 129 }, (_, i) => {
      const { x, y } = map((i / 128 - 0.5) * (width + 1.6), z, t)
      return x + ' ' + -y
    })
  return (
    <details className="strip-demo">
      <summary>把尖折线改成圆弧会怎样？</summary>
      <svg viewBox="-3.3 -2.35 6.6 2.8" role="img" aria-label="独立纸带的等比例截面">
        <path
          fill="#ae321d"
          d={
            'M' +
            coords(-h / 2)
              .concat(coords(h / 2).reverse())
              .join('L') +
            'Z'
          }
        />
        {[-1, 1].map((d) => {
          const p = map(width * d * 0.5, 0, t)
          return <circle key={d} r=".07" cx={p.x} cy={-p.y} fill="#242321" />
        })}
      </svg>
      <label>
        局部转角 {(t * crease.angle).toFixed(1)}°
        <input
          aria-label="独立纸带弯曲进度"
          type="range"
          min="0"
          max="1"
          step=".001"
          value={t}
          onChange={(e) => setT(+e.target.value)}
        />
      </label>
      <div className="body-line">
        外表面伸长<b>{(100 * (map(0, -h / 2, t).stretch - 1)).toFixed(2)}%</b>
      </div>
      <p>
        黑点之间是弯曲区。按 2% 的筛查线，折到目标角度需要 {radius.toFixed(3)} mm
        的中面半径，折线两侧各要 {(width / 2).toFixed(2)}{' '}
        mm。原纸上从这条边的中点垂直量到两侧三角形边界，分别有 {span[0].toFixed(3)} 和{' '}
        {span[1].toFixed(3)} mm。
      </p>
      <p>这是单独一条纸带。把圆弧接回整张纸还需调整邻面，重新检查滑移和碰撞。</p>
    </details>
  )
}
