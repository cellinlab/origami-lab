import { columns, residual, type Kami } from './closure.ts'
import report from './closure.json' with { type: 'json' }

export function ClosurePanel({
  path,
  k,
  station,
  select,
  go,
}: {
  path: Kami
  k: number
  station: number
  select: (i: number) => void
  go: (t: number, start?: boolean) => void
}) {
  const start = report.count - report.spans
  const rows = columns(path, k, start)
  const before = report.markers[0]
  const now = residual(path, k)
  const at = (t: number, play = false) => {
    select(2)
    go(path.labels[start] + t, play)
  }
  return (
    <>
      <h2>
        纸边收到哪了<span>第 9 步</span>
      </h2>
      <p>
        点选一行，沿紫线从正面往里看。四处都应该折出四层。色块表示这条线穿过的纸层，虚线框表示还没到位。
      </p>
      <div className="layer-columns">
        <div className="layer-key">
          <span>距中线</span>
          <span>折边</span>
          <span>前页</span>
          <span>内页</span>
          <span>底页</span>
        </div>
        {rows.map(({ x, layers, count, rim }, j) => (
          <button
            key={x}
            aria-pressed={j === station}
            onClick={() => select(j)}
            aria-label={`离中线 ${x} 毫米，穿过 ${count} 层${rim ? '和切边' : ''}`}
          >
            <b>{x.toFixed(2)}</b>
            {layers.map((on, i) => (
              <span key={i} className={on ? 'is-sheet' : i === 0 && rim ? 'is-rim' : ''}>
                {on ? '' : i === 0 && rim ? '边' : ''}
              </span>
            ))}
          </button>
        ))}
      </div>
      <div className="body-line">
        <strong>左侧 {rows[station].x.toFixed(2)} mm</strong>
        <b>
          {rows[station].count} / 4 层{rows[station].rim ? ' · 另碰到切边' : ''}
        </b>
      </div>
      <div className="corner-jumps">
        <button onClick={() => at(0, true)}>慢放收边</button>
        <button onClick={() => at(6)}>切边经过</button>
        <button onClick={() => at(report.spans)}>看止点</button>
      </div>
      <h3>离教程目标还有多远</h3>
      <div className="closure-table">
        <div>
          <span>毫米</span>
          <span>收边前</span>
          <span>当前</span>
        </div>
        {(
          [
            ['翼尖', 'tip'],
            ['侧边', 'side'],
            ['纸心', 'hub'],
          ] as const
        ).map(([name, id]) => (
          <div key={id}>
            <span>{name}</span>
            <span>{before[id].toFixed(2)}</span>
            <b>{now[id].toFixed(2)}</b>
          </div>
        ))}
      </div>
      <p>
        与提角前相比，颈尖和尾尖各移动 {now.neck.toFixed(2)} mm，后翼尖移动 {now.back.toFixed(2)}{' '}
        mm。
      </p>
      <div className="body-note">
        <b>无穿透，仍未合拢</b>
        <p>
          这 {report.spans} 段通过了整纸连续碰撞检查和 ±2%
          伸缩试算。四条测线只检查这一截的层序。纸张材料和折叠力尚未实测。
        </p>
      </div>
      <div className="corner-links">
        <a href="?mode=kami">回看整纸提角</a>
        <a href="?mode=warp&ruler=1&flow=1">第 17 步裁片 →</a>
      </div>
    </>
  )
}
