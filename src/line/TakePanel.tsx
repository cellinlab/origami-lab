import { ArrowDownToLine } from 'lucide-react'
import {
  formAt,
  phases,
  takeStart,
  takeEnd,
  takeLift,
  unloadAt,
  surveyAt,
  formLast,
} from './preform.ts'

const stops = phases.filter((p) => p.at >= takeStart && p.at <= takeEnd)
const guide = (t: number, fault?: string) => {
  if (fault === '取件未确认' || fault === '取件夹距异常')
    return '双座继续吸住试件，未确认夹持前禁止泄压。'
  if (fault === '双座未释放') return '保持四对夹指，等双座泄压确认后才可抬升。'
  if (fault === '取件升程不足') return '未达到避让高度，禁止向前移出。'
  if (fault === '取件区仍占用') return '等待取件区清空确认。禁止前叉回程。'
  if (fault) return '保持当前支撑，暂停后续动作。'
  if (t < unloadAt) return '推杆先退到纸后。四对夹指张开伸入，夹住翻面时的同一组材料点。'
  if (t <= unloadAt + 1) return '四对夹指承载后两只吸座才泄压。确认释放前禁止抬升。'
  if (t <= takeLift) return '纸张最低点由 89.58 升至 135.58 mm。升足后才允许横移。'
  return '夹架移出 250 mm，原纸留在前方待检。空叉可以返回 B 站。'
}
export function TakePanel({
  time,
  fault,
  jump,
}: {
  time: number
  fault?: string
  jump: (time: number, play?: boolean) => void
}) {
  const q = formAt(time, fault)
  return (
    <>
      <div className="leaf-run">
        <button onClick={() => jump(takeStart, true)}>重放夹持取件</button>
        <button onClick={() => jump(surveyAt)}>回到纸面探位</button>
      </div>
      <div className="leaf-holds">
        <span data-on={q.front && q.landed}>双座</span>
        <span data-on={q.takeHold}>四对夹指</span>
        <span data-on={time >= takeLift && fault !== '取件升程不足'}>抬升到位</span>
        <span data-on={time >= takeEnd && fault !== '取件区仍占用'}>通道清空</span>
      </div>
      <div className="line-list">
        {stops.map(({ label, at }, i) => (
          <button
            key={label}
            aria-pressed={time <= at && time > (stops[i - 1]?.at ?? -1)}
            onClick={() => jump(at)}
          >
            {label}
          </button>
        ))}
        <button onClick={() => jump(unloadAt + 1)}>双座泄压</button>
      </div>
      <dl>
        {[
          ['抬升', q.takeZ],
          ['纸张前移', q.takeHold ? -q.takeY : 0],
          ['推杆 Y', q.cy],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {Number(value).toFixed(1)} <small>mm</small>
            </dd>
          </div>
        ))}
      </dl>
      <input
        style={{ width: '100%' }}
        aria-label="中站试折进度"
        type="range"
        min="0"
        max={formLast}
        step=".01"
        value={time}
        onChange={(e) => jump(+e.target.value)}
      />
      <p>{guide(time, fault)}</p>
      <button className="bench-link" disabled={!!fault} onClick={() => jump(time, true)}>
        {time < takeEnd ? '继续到待检位' : '空叉返回 B 站'}
      </button>
      <div className="cell-load">
        <b>八个夹球怎样受力</b>
        <p>
          假设纸张 65 g/m²、摩擦系数 0.3，抬升用 0.8 秒、前移用 1.6 秒。刚体平衡试算中单球法向力最高
          4.53 mN，未计纸张回弹与装配误差。
        </p>
      </div>
      <a className="line-download" href="./line/B10-installed.zip" download>
        <ArrowDownToLine size={18} />
        取件架 STEP、垫柱 STL 与夹力表
      </a>
    </>
  )
}
