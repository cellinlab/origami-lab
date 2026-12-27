import type { Run } from './controller.ts'
import { top, magazine, type Feed, type Pick } from './feeder.ts'

export function FeedPanel({
  feed,
  state,
  playing,
  pick,
  choose,
}: {
  feed: Feed
  state: Run
  playing: boolean
  pick: Pick
  choose: (value: Pick) => void
}) {
  const sample = state.log.find((e) => e.caliper)
  const known = sample && sample.result !== 'timeout'
  const arm = feed.arm
  const source = arm.tray ? '托盘已接手' : arm.cup ? '中央吸盘保持' : '纸仓支撑'
  return (
    <section className="probe-display" aria-label="纸仓与测厚叉">
      {!state.pos && !playing ? (
        <label className="probe-limit">
          取纸试验
          <select value={pick} onChange={(e) => choose(+e.target.value as Pick)}>
            <option value={1}>单张 · 正常上料</option>
            <option value={2}>双张 · 验证拦截</option>
          </select>
        </label>
      ) : null}
      <div>
        纸仓余量{' '}
        <b>{magazine.count - (arm.x !== magazine.x || (arm.hz > top && arm.cup) ? pick : 0)} 张</b>
      </div>
      <div>
        吸盘横坐标 <b>{arm.hx.toFixed(1)} mm</b>
      </div>
      <div>
        测厚叉伸出{' '}
        <b>
          {feed.fork.toFixed(1)} / {magazine.reach} mm
        </b>
      </div>
      <div>
        模拟测厚{' '}
        <b className={sample?.result === 'reject' ? 'attention' : ''}>
          {known ? sample.caliper!.um.toFixed(0) + ' μm' : sample ? '无信号' : '待测'}
        </b>
      </div>
      <small>{source} · 每次试取一组，未验证实物分张</small>
    </section>
  )
}
