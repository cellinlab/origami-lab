import { columns, residual, section, sideError, type Kami } from './closure.ts'
import report from './closure.json' with { type: 'json' }

function Profile({
  path,
  k,
  row,
}: {
  path: Kami
  k: number
  row: ReturnType<typeof columns>[number]
}) {
  const cut = section(path, k)
  const x = 24 - row.x
  const [rim, height] = cut.edge[0]
  return (
    <div className="paper-profile">
      <div>
        <strong>横截面</strong>
        <span>距中线 · mm</span>
      </div>
      <svg
        viewBox="-1 -17 26 29"
        role="img"
        aria-label={`纸边距中线 ${(-rim).toFixed(2)} 毫米，回弯最近处 ${cut.bend.toFixed(2)} 毫米`}
      >
        {[20, 15, 10, 5, 0].map((n) => (
          <g key={n}>
            <path d={`M${24 - n} -16V10`} stroke={n ? '#e3ded7' : '#a6a098'} strokeWidth=".08" />
            <text x={24 - n} y="11.4" textAnchor="middle">
              {n}
            </text>
          </g>
        ))}
        <svg x="0" y="-17" width="24" height="27" viewBox="-24 -17 24 27" overflow="hidden">
          <path
            d={cut.contours.map(([a, b, c, d]) => `M${a},${-b}L${c},${-d}`).join('')}
            fill="none"
            stroke="#a54124"
            strokeLinecap="round"
            strokeWidth=".092"
          />
          <circle cx={rim} cy={-height} r=".35" fill="#d54c22" />
        </svg>
        <path d={`M${x} -16V10`} stroke="#754bb8" strokeWidth=".12" strokeDasharray=".42 .24" />
        {row.hits.map((hit) => (
          <circle key={hit.label} cx={x} cy={-hit.z} r=".20" fill="#6841ae" />
        ))}
      </svg>
      <div>
        <span>
          正面纸边 <b>{(-rim).toFixed(2)}</b>
        </span>
        <span>
          回弯最近处 <b>{cut.bend.toFixed(2)}</b>
        </span>
      </div>
    </div>
  )
}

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
    select(t >= report.spans ? 1 : 2)
    go(path.labels[start] + t, play)
  }
  return (
    <>
      <h2>
        纸边收到哪了<span>第 9 步</span>
      </h2>
      <p>点选一行，沿紫线从正面往里看。教程中四处各有四层。虚线框表示缺层。</p>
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
        <button onClick={() => at(6)}>首次经过</button>
        <button onClick={() => at(report.spans + 34)}>再次经过</button>
      </div>
      <Profile path={path} k={k} row={rows[station]} />
      <div className="corner-jumps">
        <button onClick={() => at(report.spans)}>继续收边</button>
        <button onClick={() => at(report.spans + 36)}>回带纸心</button>
        <button onClick={() => at(report.spans + 62)}>推入回弯</button>
        <button onClick={() => at(path.count - start)}>看止点</button>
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
            ['侧边横距', 'side'],
            ['纸心', 'hub'],
          ] as const
        ).map(([name, id]) => (
          <div key={id}>
            <span>{name}</span>
            <span>{before[id].toFixed(2)}</span>
            <b>{now[id].toFixed(2)}</b>
          </div>
        ))}
        <div>
          <span>侧边直距</span>
          <span>{sideError(path, start).toFixed(2)}</span>
          <b>{sideError(path, k).toFixed(2)}</b>
        </div>
      </div>
      <p>横距量到中线，直距量到教程里同一点的三维位置。纸边靠近中线时，也可能沿中线滑远。</p>
      <p>
        与提角前相比，颈尖和尾尖各移动 {now.neck.toFixed(2)} mm，后翼尖移动 {now.back.toFixed(2)}{' '}
        mm。
      </p>
      <div className="body-note">
        <b>未检出穿透，仍未合拢</b>
        <p>
          这 {path.count - start} 段通过了整纸连续碰撞检查和 ±2%
          伸缩试算。四条测线只检查这一截的层序。纸张材料和折叠力尚未实测。
        </p>
      </div>
      <div className="corner-links">
        <a href="?mode=kami">回看整纸提角</a>
        <a href="?mode=warp&slip=1">第 17 步裁片 →</a>
      </div>
    </>
  )
}
