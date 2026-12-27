import type { Step } from './body.ts'
import order from './order.json' with { type: 'json' }

import directorOrder from './directorOrder.json' with { type: 'json' }
import joinOrder from './joinOrder.json' with { type: 'json' }

export function example(step: Step, joint = false, fitted = false) {
  return (fitted ? directorOrder : joint ? joinOrder : order).find((r) => r.step === step)!.skin
    .witness
}

export function LayerOrder({
  step,
  active,
  joint,
  fitted,
  index,
  select,
}: {
  step: Step
  active: boolean
  fitted: boolean
  joint: boolean
  index: number
  select: (k: number | null) => void
}) {
  const { mid, skin } = (fitted ? directorOrder : joint ? joinOrder : order).find(
    (r) => r.step === step,
  )!
  const w = skin.witness
  const frames = [Math.floor(w.t), w.t, Math.ceil(w.t)]
  return (
    <div className="order-cut">
      <h3>两帧之间的纸层</h3>
      <p>
        按{step === 17 ? '跟随喙尖' : '固定'}模式检查 441 条测线。中面分组倒序 {mid.wrong}{' '}
        次，实体进出顺序异常 {skin.wrong} 次，未决比较 {skin.unknown + mid.unknown} 次。
      </p>
      <p>
        共 {skin.missed.toLocaleString('en')} 个「测线 ×
        帧间区间」出现了两端都看不到的实体段数。点下面三个位置对照同一条测线。
      </p>
      <div className="cut-times">
        {[w.before, w.between, w.after].map((v, i) => (
          <button
            key={i}
            aria-pressed={active && Math.abs(index - frames[i]) < 1e-7}
            onClick={() => select(frames[i])}
          >
            {i === 1 ? '帧间' : '第 ' + (frames[i] + 1) + ' 帧'}
            <b>{v.length / 2} 段</b>
          </button>
        ))}
      </div>
      {active && (
        <button className="measure-toggle" onClick={() => select(null)}>
          恢复中心线
        </button>
      )}
      <small>
        这三处帧间对照使用的测线偏移 ({w.x}, {w.y})
        mm。截面每进出一次记一段。绕过折弯时，一段可连着两层纸。
        {joint ? '下方可按原纸片区复核。' : '分组检查不区分组内每一层。'}
      </small>
    </div>
  )
}
