import { headYaw, drawEnd, sideSwitch, sideEnd } from './draw.ts'
import { braceAt, braceEnd, seated, pinch } from './brace.ts'
import { gripLoad, requiredGrip } from './braceLoad.ts'
import type { inspect } from './closing.ts'
import type { FormSheet } from './preformSheet.ts'
import type { Stop } from './cycle.ts'

export function braceMessage(q: Stop, alarm: boolean, failedShape: boolean) {
  if (failedShape) return '中线夹已退出。纸边和间隙仍超限，两侧吸头与四对夹指保持，禁止翻面。'
  if (alarm) return '暂停当前动作，保留已有夹持。复位后可改选摩擦系数和故障。'
  if (q.braceStroke! < seated)
    return '滚轮停在纸外。下指托底，上指轻夹同一张纸。剖视仅显示中线两侧各 2.2 mm。'
  if (q.braceStroke! > seated)
    return '两侧保持吸附。确认原夹指接手，再收回中线夹并复测。松夹回弹待测。'
  return '中线夹保持，两根吸杆先右后左收边。下方比较单段受力估算，画面仍沿给定纸形运动。'
}
export function AlternatePanel({
  sheet,
  q,
  reading,
  mu,
}: {
  sheet: FormSheet
  q: Stop
  reading: ReturnType<typeof inspect>
  mu: number
}) {
  const stroke = q.drawStroke!
  const spin = headYaw(sheet, stroke)
  const at = q.braceStroke
  if (at !== undefined && at !== seated && at !== braceEnd) {
    const r = braceAt(at)
    const gap = r.upper - r.lower - 2 * pinch.radius
    return (
      <section className="probe-display" aria-label="中线夹">
        <div>
          {at < seated ? '进场与贴合' : '卸载与撤回'}
          <b>
            {at.toFixed(1)} / {braceEnd} 段
          </b>
        </div>
        <meter value={at} max={braceEnd} aria-label="中线夹行程" />
        <div>
          夹指伸出量<b>{(r.slide - pinch.parked).toFixed(2)} mm</b>
        </div>
        <div>
          软头自由间距<b>{gap.toFixed(3)} mm</b>
        </div>
        <div>
          摩擦系数 · 假设 / 需用
          <b>
            {mu.toFixed(2)} / {requiredGrip.toFixed(5)}
          </b>
        </div>
        <small>间距按球头未压缩时的外形计算。名义纸厚 0.072 mm，预压时软头各让位 0.020 mm。</small>
      </section>
    )
  }
  const load = at === seated ? gripLoad(stroke - drawEnd) : null
  return (
    <>
      {load && (
        <section className="probe-display" aria-label="中线夹受力">
          <div>
            {stroke === drawEnd ? '首段预计位移' : '该段预计位移'}
            <b>未夹 / 夹持</b>
          </div>
          <div>
            中线夹点
            <b>
              {load.free.toFixed(2)} / {load.held.toFixed(2)} μm
            </b>
          </div>
          <div>
            整条中线最大值
            <b>
              {load.seamFree.toFixed(2)} / {load.seamHeld.toFixed(2)} μm
            </b>
          </div>
          <div>
            下指 / 上指载荷
            <b>
              {load.bottom.toFixed(2)} / {load.top.toFixed(2)} mN
            </b>
          </div>
          <div>
            摩擦系数 · 假设 / 需用
            <b>
              {mu.toFixed(2)} / {requiredGrip.toFixed(5)}
            </b>
          </div>
          <small>64 段按给定纸形逐段估算。放开中线其他位置后，完整首段未通过整纸检查。</small>
        </section>
      )}
      <section className="probe-display" aria-label="分侧收折">
        <div>
          {stroke === drawEnd
            ? '保持待命'
            : stroke === sideEnd
              ? '两侧保持'
              : stroke === sideSwitch
                ? '换侧保持'
                : stroke < sideSwitch
                  ? '右侧进给'
                  : '左侧进给'}
          <b>
            {(stroke - drawEnd).toFixed(1)} / {sideEnd - drawEnd} 段
          </b>
        </div>
        <meter min={0} max={sideEnd - drawEnd} value={stroke - drawEnd} aria-label="分侧收折进度" />
        <div>
          边距 · 左 / 右
          <b>
            {reading.left.offset.toFixed(2)} / {reading.right.offset.toFixed(2)} mm
          </b>
        </div>
        <div>
          间隙 · 左 / 右
          <b>
            {reading.left.gap?.toFixed(2) ?? '—'} / {reading.right.gap?.toFixed(2) ?? '—'} mm
          </b>
        </div>
        <div>
          吸杆转角 · 左 / 右
          <b>
            {((spin[1] * 180) / Math.PI).toFixed(1)}° / {((spin[0] * 180) / Math.PI).toFixed(1)}°
          </b>
        </div>
        <small>按两侧较大值验收。杆上深线标示转角，吸力与滑移待测。</small>
      </section>
    </>
  )
}
