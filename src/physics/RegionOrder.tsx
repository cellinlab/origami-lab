import type { Step } from './body.ts'
import report from './joinOrder.json' with { type: 'json' }

export const repeatedLine = (step: Step) => report.find((r) => r.step === step)!.regions.end.example

export function RegionOrder({
  step,
  index,
  center,
  repeat,
  select,
}: {
  step: Step
  index: number
  center: boolean
  repeat: boolean
  select: (repeat: boolean) => void
}) {
  const { ref, trace, end, reversed, windows } = report.find((r) => r.step === step)!.regions
  const last = trace.at(-1)!.r
  const final = index === last
  const interval = trace.find((row) => row.l < index && row.r > index)
  const hits =
    repeat && final
      ? end.example?.hits
      : center && final
        ? end.center.hits
        : center && interval
          ? interval.ids.map((id, j) => ({ id, sign: interval.faces[j] }))
          : null
  const repeatHere = hits?.some((h, j) => j && hits[j - 1].id === h.id)
  return (
    <section className="region-order">
      <h3>逐片核对纸层</h3>
      <small>
        {step === 9
          ? '参考为教程花瓣折重叠处的 6 层。'
          : '参考为理想喙颈完全重叠处的 16 层。开口处测线常只经过其中几层。'}
      </small>
      <div className="body-line">
        步末顺序和朝向完全一致<b>{end.complete} / 441 条</b>
      </div>
      <div className="body-line">
        步末重复经过同一片区<b>{end.doubles} / 441 条</b>
      </div>
      <p>
        按原纸片区从前往后读，{windows.toLocaleString('en')} 个帧间小区间里，不同片区倒序 {reversed}{' '}
        次。
      </p>
      <div className="region-buttons">
        <button onClick={() => select(false)} aria-pressed={center && final}>
          步末中心线
        </button>
        {end.example && (
          <button onClick={() => select(true)} aria-pressed={repeat && final}>
            定位重复片区
          </button>
        )}
      </div>
      {hits && (
        <div className="region-strip" aria-label="测线穿过的片区及法向朝向">
          {hits.map(({ id, sign }, j) => (
            <b
              key={j}
              className={hits[j - 1]?.id === id || hits[j + 1]?.id === id ? 'revisit' : ''}
            >
              {id + 1}
              {sign > 0 ? '↑' : '↓'}
            </b>
          ))}
          {!hits.length && <small>当前中心线未穿过纸面。</small>}
        </div>
      )}
      {repeatHere && (
        <p>相邻的相同数字来自同一片区的两个位置。箭头相反说明纸面转回，单凭这一点无法判定穿模。</p>
      )}
      <small>
        按理想模型步末重叠区编号 1 至 {ref.ids.length}。↑ 法向朝前，↓ 朝后。
        {step === 9
          ? '1、2 为提起的翼片，3 至 6 为其下方纸片。'
          : '1–4 为前颈，5–12 为喙，13–16 为后颈。'}
      </small>
      {repeat && final && end.example && (
        <small>
          相对跟随中心偏移 ({end.example.x}, {end.example.y}) mm，编号条显示这条测线的中面交点。
        </small>
      )}
      {center && !final && <small>拖动时显示当前中心线的帧间顺序，切换事件处留空。</small>}
    </section>
  )
}
