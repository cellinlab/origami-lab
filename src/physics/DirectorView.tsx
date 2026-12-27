import { ConflictMap } from './ConflictMap.tsx'
import { Vector3 } from 'three'
import type { Step } from './body.ts'
import order from './directorOrder.json' with { type: 'json' }
import prior from './joint.json' with { type: 'json' }
import report from './directors.json' with { type: 'json' }
import { gauge, screen } from './prefold.ts'

type Props = { step: Step; index: number; p: Vector3[]; u: Vector3[]; locate: (i: number) => void }
export function DirectorView({ step, index, p, u, locate }: Props) {
  const { pairs } = order.find((r) => r.step === step)!
  const { original, before, after } = pairs
  const {
    directors: { points },
    count,
    bulk,
  } = report.find((r) => r.step === step)!
  const old = prior.find((r) => r.step === step)!.after.points
  const k = Math.min(Math.floor(index), count - 2)
  const prev =
    2 *
    new Vector3()
      .fromArray(original[k])
      .lerp(new Vector3().fromArray(original[k + 1]), index - k)
      .length()
  const now = p[after.i].distanceTo(p[points.n + after.i])
  const limit = gauge * (1 + screen)
  const scale = 144 / Math.max(before.max, after.max, limit)
  return (
    <section className="comparison">
      <h3>
        正反面间距修正
        <button className="measure-toggle" onClick={() => locate(after.i)}>
          定位对照点
        </button>
      </h3>
      <svg
        role="img"
        aria-label="正反面同一对点修正前后距离，虚线为加百分之二的原纸厚度"
        viewBox="0 0 300 67"
      >
        <path d={'M' + (58 + limit * scale) + ' 5v56'} stroke="#494438" strokeDasharray="2 2" />
        {[prev, now].map((value, i) => (
          <g
            key={i}
            transform={'translate(0 ' + (19 + 28 * i) + ')'}
            fill={i ? '#136d69' : '#a65435'}
          >
            <text x="9" y="4" fontSize="12">
              {i ? '修正后' : '修正前'}
            </text>
            <path d={'M58 0h' + value * scale} stroke={i ? '#136d69' : '#a65435'} strokeWidth="7" />
            <text x="290" y="4" fontSize="13" textAnchor="end">
              {value.toFixed(5)} mm
            </text>
          </g>
        ))}
      </svg>
      <small>拖动进度条跟踪第 {after.i + 1} 对材料点。虚线为标称厚度的 102%，只用于初筛。</small>
      <div className="body-line">
        全程高于虚线的点对
        <b>
          {old.always} → {points.always}
        </b>
      </div>
      <p>
        有 {pairs.cleared} 对原先全程超限，修正后全程都在筛查线内。整纸仍有局部伸长到原长的{' '}
        <b className="body-risk">{bulk.max.toFixed(3)} 倍</b>，未通过材料检查。
      </p>
      <ConflictMap u={u} conflict={pairs.conflict} locate={locate} />
      <details>
        <summary>对照调整前的整纸</summary>
        <p>
          同一批 {points.n} 对中，有 {pairs.worsened} 对原先一直在线内，调整后曾越线。新增全程超限{' '}
          {pairs.newlyOver} 对。各处网格疏密不同，点数比例不能换算成纸张面积。
        </p>
        <a
          className="measure-toggle"
          href={'?mode=round&step=' + step + '&joint=1&original=1&time=' + index / (count - 1)}
        >
          打开调整前的整纸
        </a>
      </details>
    </section>
  )
}
