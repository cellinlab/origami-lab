import { useState } from 'react'
import { gapAreas, columns, residual, section, sideError, type Kami } from './closure.ts'
import report from './closure.json' with { type: 'json' }
import feed from './infeed.json' with { type: 'json' }
import turn from './turn.json' with { type: 'json' }
import pressed from './squeeze.json' with { type: 'json' }
import approach from './reach.json' with { type: 'json' }
import reach from './reachRays.json' with { type: 'json' }
import scan from './turnRays.json' with { type: 'json' }

const names: Record<number, string> = {
  [-3]: '前页跨到内页',
  [-2]: '回弯外侧',
  [-1]: '切边',
  1: '折边',
  2: '前页',
  3: '内页',
  4: '底页',
}

function Profile({
  path,
  k,
  row,
}: {
  path: Kami
  k: number
  row: ReturnType<typeof columns>[number]
}) {
  const [wide, setWide] = useState(false)
  const arriving = k > turn.count
  const zoom = row.x === scan.bands[0].x && !wide
  const detail = zoom && !arriving
  const bottom = detail ? 6.75 : 16
  const cut = section(path, k)
  const x = 24 - row.x
  const [rim, height] = cut.edge[0]
  const outer = scan.bands[3].x
  const inner = scan.bands[0].x
  const stop = Math.max(-rim, inner)
  const covered = outer - stop
  const lip = cut.edge[1][0] - rim
  return (
    <div className="paper-profile">
      <div>
        <strong>{zoom ? '中线附近' : '横截面'}</strong>
        {row.x === scan.bands[0].x && (
          <button onClick={() => setWide(!wide)}>{zoom ? '全截面' : '放大中线'}</button>
        )}
        <span>距中线 · mm</span>
      </div>
      <svg
        style={zoom && arriving ? { maxWidth: 176 } : undefined}
        viewBox={detail ? '16.2 -1.95 8.2 8.9' : zoom ? '9 -16 16 33' : '-1 -17 26 34'}
        role="img"
        aria-label={`纸边距中线 ${(-rim).toFixed(2)} 毫米，回弯最近处 ${cut.bend.toFixed(2)} 毫米`}
      >
        {(detail
          ? [7, 6, 5, 4, 3, 2, 1, 0]
          : zoom
            ? [14, 12, 10, 8, 6, 4, 2, 0]
            : [20, 15, 10, 5, 0]
        ).map((n) => (
          <g key={n}>
            <path
              d={`M${24 - n} -16V15`}
              stroke={n ? '#e3ded7' : '#a6a098'}
              strokeWidth={zoom ? 0.02 : 0.08}
            />
            <text
              x={24 - n}
              y={bottom}
              style={{ fontSize: detail ? 0.4 : zoom ? 0.88 : 1.2 }}
              textAnchor="middle"
            >
              {n}
            </text>
          </g>
        ))}
        <svg x="0" y="-17" width="24" height="32" viewBox="-24 -17 24 32" overflow="hidden">
          <path
            d={cut.contours.map(([a, b, c, d]) => `M${a},${-b}L${c},${-d}`).join('')}
            fill="none"
            stroke="#a54124"
            strokeLinecap="round"
            strokeWidth={zoom ? 0.035 : 0.092}
          />
          <circle cx={rim} cy={-height} r=".35" fill="#d54c22" />
        </svg>
        <path
          d={`M${x} -16V15`}
          stroke="#754bb8"
          strokeWidth={zoom ? 0.045 : 0.12}
          strokeDasharray={zoom ? '.2 .1' : '.42 .24'}
        />
        {row.hits.map((hit, i) => (
          <circle key={i} cx={x} cy={-hit.z} r={detail ? 0.05 : zoom ? 0.1 : 0.2} fill="#6841ae" />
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
      <div className="covered-span">
        <span>连续四层</span>
        <strong>{covered.toFixed(2)} mm</strong>
      </div>
      <div className="covered-track" aria-hidden="true">
        <i style={{ width: (100 * covered) / (outer - inner) + '%' }} />
      </div>
      <div>
        <span>
          {outer} → {stop.toFixed(3)} mm
        </span>
        <span>切边投影 {(lip * 1000).toFixed(1)} μm</span>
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
  const pressing = k >= approach.count
  const settling = k >= pressed.count
  const from = settling ? pressed.count : approach.count
  const oldGaps = pressing ? columns(path, from, start)[station].gaps : []
  const area = (at: number) => gapAreas(section(path, at).contours)
  const beforeArea = pressing ? area(from) : []
  const currentArea = pressing ? area(k) : []
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0).toFixed(2)
  const row = rows[station]
  const turnStart = feed.count - start
  const arrive = turn.count - start
  const [rim, front] = reach.bands[0].events.map((e) => Number(e[0]))
  const throughRim = arrive + Math.round(500 * (rim + front)) / 1000
  const times = scan.bands[0].events.map((event) => Number(event[0]))
  const between = (i: number) => turnStart + Math.round(500 * (times[i] + times[i + 1])) / 1000
  const at = (t: number, play = false) => {
    select(t >= turnStart ? 0 : t >= report.spans ? 1 : 2)
    go(path.labels[start] + t, play)
  }
  return (
    <>
      <h2>
        纸边收到哪了<span>第 9 步</span>
      </h2>
      <p>点选一行，沿紫线从正面往里看。每格代表原纸上的一个区域，穿过该区正反两面才填色。</p>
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
            aria-label={`离中线 ${x} 毫米，穿过 ${count} 个完整区域${rim ? '和切边' : ''}`}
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
        <strong>左侧 {row.x.toFixed(2)} mm</strong>
        <b>{row.tangent ? '相切' : <>完整区域 {row.count} / 4</>}</b>
      </div>
      <div className="ply-order">
        <span>
          {row.tangent
            ? '测线碰到弯头，暂不计数'
            : row.passes.map((code) => names[code]).join(' → ')}
        </span>
      </div>
      <div className="corner-jumps">
        <button onClick={() => at(arrive, true)}>慢放折边</button>
        <button onClick={() => at(arrive)}>三层到位</button>
        <button onClick={() => at(throughRim)}>切边经过</button>
        <button onClick={() => at(Math.ceil(arrive + front))}>四层到位</button>
        <button onClick={() => at(approach.count - start)}>收拢前</button>
        <button onClick={() => at(approach.count - start, true)}>慢放收拢</button>
        <button onClick={() => at(pressed.count - start)}>调整前</button>
        <button onClick={() => at(pressed.count - start, true)}>慢放调整</button>
        <button onClick={() => at(path.count - start)}>看止点</button>
      </div>
      {row.gaps.length > 0 && (
        <div className="ray-gaps">
          <strong>四层还没有贴合</strong>
          <div>
            {row.gaps.map((gap, i) => (
              <span key={i}>
                {['折边与前页', '前页与内页', '内页与底页'][i]}
                <b>{gap.toFixed(3)} mm</b>
                {pressing && <small>原 {oldGaps[i].toFixed(3)}</small>}
              </span>
            ))}
          </div>
          {pressing && (
            <>
              <p>“原”是{settling ? '调整' : '收拢'}前的空隙。用下表对照整段截面。</p>
              <div className="area-comparison">
                <b>空隙面积合计</b>
                <b>
                  {sum(beforeArea)} → {sum(currentArea)} mm²
                </b>
              </div>
              <div>
                {currentArea.map((v, i) => (
                  <span key={i}>
                    {['折边与前页', '前页与内页', '内页与底页'][i]}
                    <b>{v.toFixed(2)} mm²</b>
                    <small>原 {beforeArea[i].toFixed(2)}</small>
                  </span>
                ))}
              </div>
              <p>在截面上，从 3.17 到 16.53 mm，沿四层轮廓累加三道空隙。</p>
            </>
          )}
          <p>沿紫线量相邻两层之间的空隙。这是测线方向的距离，不能当作纸厚或最小间隙。</p>
        </div>
      )}
      <Profile path={path} k={k} row={row} />
      <p>
        色条只量 16.53 到 3.17 mm 之间连续四层的宽度。最后 {path.count - approach.count + 30}{' '}
        段，截面前后各 0.7 mm 的连续纸面也保持了这个顺序。
      </p>
      <h3>回看内页</h3>
      <div className="corner-jumps">
        <button onClick={() => at(turnStart + 51, true)}>慢放回弯</button>
        <button onClick={() => at(between(0))}>碰到弯头</button>
        <button onClick={() => at(between(1))}>两次穿过前页</button>
        <button onClick={() => at(between(2))}>跨过折痕</button>
      </div>
      <p>回弯经过时，紫线能两次穿过前页。等第二对交点都落在内页上，才算内页到位。</p>
      <h3>回看收边</h3>
      <div className="corner-jumps">
        <button onClick={() => at(0, true)}>慢放收边</button>
        <button onClick={() => at(6)}>首次经过</button>
        <button onClick={() => at(report.spans)}>继续收边</button>
        <button onClick={() => at(report.spans + 34)}>再次经过</button>
        <button onClick={() => at(report.spans + 36)}>回带纸心</button>
        <button onClick={() => at(report.spans + 62)}>推入回弯</button>
        <button onClick={() => at(turnStart)}>上次止点</button>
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
          伸缩试算。截面以外的层序仍待检查。纸张材料和折叠力尚未实测。
        </p>
      </div>
      <div className="corner-links">
        <a href="?mode=kami">回看整纸提角</a>
        <a href="?mode=warp&space=1&relax=1">第 17 步裁片 →</a>
      </div>
    </>
  )
}
