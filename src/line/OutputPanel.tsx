import { frictionRequired, outputAt, slide } from './output.ts'
import loads from './outputLoads.json' with { type: 'json' }

type Props = {
  stroke?: number
  mu: number
  change: (value: number) => void
  locked: boolean
  replay?: () => void
}
export function OutputPanel({ stroke, mu, change, locked, replay }: Props) {
  if (stroke === undefined)
    return (
      <label className="probe-limit">
        接料托点摩擦系数
        <select value={mu} disabled={locked} onChange={(e) => change(+e.target.value)}>
          <option value={0.15}>0.15 · 假设</option>
          <option value={0.1}>0.10 · 偏差检验</option>
          <option value={0.05}>0.05 · 试滑</option>
        </select>
      </label>
    )
  const q = outputAt(stroke)
  const distance = q.y - slide.outY,
    [front, , rear] = loads.outbound[1].normal_mN
  return (
    <div className="inspection">
      <section className="probe-display" aria-label="接料抽屉">
        <div>
          抽屉伸入
          <b>
            {distance.toFixed(1)} / {slide.inY - slide.outY} mm
          </b>
        </div>
        <meter min={0} max={slide.inY - slide.outY} value={distance} aria-label="抽屉伸入量" />
        <div>
          夹架抬升<b>{q.rise.toFixed(2)} mm</b>
        </div>
        <div>
          当前支撑<b>{stroke < 4 ? '四对夹指' : stroke <= 5 ? '夹指交接中' : '四个软托'}</b>
        </div>
        <div>
          摩擦假设 / 所需下限
          <b>
            {mu.toFixed(2)} / {frictionRequired.toFixed(3)}
          </b>
        </div>
        <div>
          顶杆压缩<b>{(slide.spring - q.extension).toFixed(2)} mm</b>
        </div>
        {stroke >= 5 && (
          <div>
            前 / 后单点静载估计
            <b>
              {front.toFixed(2)} / {rear.toFixed(2)} mN
            </b>
          </div>
        )}
        {stroke >= 8 && (
          <div>
            横梁下方名义余量<b>{loads.gap.toFixed(2)} mm</b>
          </div>
        )}
        <small>托高偏差 ±0.05 mm · 未模拟松夹回弹</small>
      </section>
      {replay && (
        <button className="jump-close" onClick={replay}>
          重放下料
        </button>
      )}
    </div>
  )
}
