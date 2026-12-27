import { useState } from 'react'
import { HistoryView } from './HistoryView.tsx'
import { Vector3 } from 'three'
import { squareStart, timeOf } from './squareStart.ts'
import { gauge } from './prefold.ts'
import { scaleMax } from './spacing.ts'
import { decodeSquare, skinPair, type SquareState } from './square.ts'
import { verifyHash } from './playback.ts'
import report from './square.json' with { type: 'json' }

export async function loadSquare() {
  const res = await fetch('./physics/square.bin')
  if (!res.ok) throw Error('missing square data')
  const data = await res.arrayBuffer()
  await verifyHash(data, report.hash)
  const field = decodeSquare(data)
  if (
    field.cells !== report.cells ||
    field.count !== report.count ||
    field.inc !== report.inc ||
    gauge !== report.gauge
  )
    throw Error('square metadata')
  return field
}
const pct = (v: number) => (100 * v).toFixed(2) + '%'
const radius = 150 / Math.SQRT2
const X = new Vector3(1, 0, 0)
export function SquarePanel({
  t,
  state,
  heat,
  toggle,
  seek,
  detail,
  magnify,
}: {
  t: number
  state: SquareState
  heat: boolean
  toggle: () => void
  detail: boolean
  magnify: () => void
  seek: (t: number) => void
}) {
  const [vertical, setVertical] = useState(false)
  const [step, setStep] = useState<9 | 17>(() =>
    new URLSearchParams(location.search).get('trace') === '17' ? 17 : 9,
  )
  const guide = squareStart(t, 0)
  const cut = Array.from(
    { length: 193 },
    (_, i) =>
      new Vector3(vertical ? 0 : (i / 96 - 1) * radius, vertical ? (i / 96 - 1) * radius : 0, 0),
  )
  const point = (p: Vector3) => {
    const q = p.applyAxisAngle(X, state.a)
    return [vertical ? q.y : q.x, -q.z].join(',')
  }
  const tips = [
    new Vector3(radius, 0, 0),
    new Vector3(-radius, 0, 0),
    new Vector3(0, radius, 0),
    new Vector3(0, -radius, 0),
  ]
  const [x1, x2, y1, y2] = tips.map((p) => state.map(p))
  const center = state.map(cut[96])
  const cornerError = Math.max(...tips.map((u) => state.map(u).distanceTo(guide.map(u))))
  const centerError = center.distanceTo(guide.map(cut[96]))
  const span = report.spans[state.index]
  const earlier = report.spans.slice(0, state.index + 1)
  const lower = Math.min(...earlier.map((s) => s.lower)),
    upper = Math.max(...earlier.map((s) => s.upper))
  const gap = report.spacing
  const pair = skinPair(state, gap.uv, gap.sides)
  const old = squareStart(t)
  const v = state.frame(cut[96])
  const centerChange = v.du.add(v.dv).length() / Math.SQRT2 - 1
  return (
    <>
      <h2>
        收成双正方形<span>第 6 步</span>
      </h2>
      <a className="press-link" href={'?mode=prefold&step=6&press=1&guide=1&trace=' + step}>
        从收拢止点引导内层 →
      </a>
      <div className="body-line">
        教程进度 <b>{pct(t - 5)}</b>
      </div>
      <div className="preset axes">
        <button aria-pressed={!vertical} onClick={() => setVertical(false)}>
          左右角截线
        </button>
        <button aria-pressed={vertical} onClick={() => setVertical(true)}>
          上下角截线
        </button>
      </div>
      <svg
        viewBox="-116 -60 232 130"
        role="img"
        aria-label={(vertical ? '上下纸角' : '左右纸角') + '的纸心截线，虚线为理想教程，实线为厚纸'}
      >
        <path d="M-106 0H106 M0 -55V65" stroke="#dbd5ca" strokeWidth=".6" />
        <polyline
          fill="none"
          points={cut.map((u) => point(guide.map(u))).join(' ')}
          stroke="#176662"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
        <polyline
          fill="none"
          points={cut.map((u) => point(state.map(u))).join(' ')}
          stroke="#cf3120"
          strokeWidth="1.4"
        />
        {[0, 96, 192].map((i) => {
          const v = state.map(cut[i]).applyAxisAngle(X, state.a)
          return <circle key={i} cx={vertical ? v.y : v.x} cy={-v.z} r="2.3" fill="#cf3120" />
        })}
      </svg>
      <div className="square-key">
        <span>厚纸截线</span>
        <span>教程目标</span>
      </div>
      <div className="body-line">
        左右纸角间距 <b>{x1.distanceTo(x2).toFixed(2)} mm</b>
      </div>
      <div className="body-line">
        上下纸角间距 <b>{y1.distanceTo(y2).toFixed(2)} mm</b>
      </div>
      <div className="body-line">
        本区间末整纸高度上界 <b>{(Math.ceil(span.extent * 100) / 100).toFixed(2)} mm</b>
      </div>
      <small>沿收拢方向量整张纸，包含中部拱起和纸厚。到止点仍未压平。</small>
      <div className="body-line">
        四角最大偏差 <b>{cornerError.toFixed(2)} mm</b>
      </div>
      <div className="body-line">
        纸心偏差 <b>{centerError.toFixed(2)} mm</b>
      </div>
      <h3>纸层最窄间隙</h3>
      <div className="body-line">
        整段范围
        <b>
          {gap.minimum} – {(Math.ceil(gap.separation * 1e5) / 1e5).toFixed(5)} mm
        </b>
      </div>
      <div className="body-line">
        同一对点此刻相距<b>{pair.separation.toFixed(5)} mm</b>
      </div>
      <small>
        只比较原纸上相距至少 {gap.cutoff} mm 的区域。取样两点在平纸上相距 {gap.rest.toFixed(2)}{' '}
        mm，止点的距离给出上界。
      </small>
      <button className="chart-toggle" aria-pressed={detail} onClick={magnify}>
        {detail ? '返回整张纸' : '放大止点间隙'}
      </button>
      {detail && (
        <small>
          仅显示两处宽 0.64 mm 的局部。蓝线连接相对的纸面，纸厚和间隙按同一比例显示。拖动可旋转。
        </small>
      )}
      <button className="chart-toggle" aria-pressed={heat && !detail} onClick={toggle}>
        {heat && !detail ? '恢复纸张颜色' : '查看全纸位置偏差'}
      </button>
      {heat && !detail && (
        <div className="square-scale">
          <div />0 mm <span>{scaleMax} mm</span>
        </div>
      )}
      <div className="preset axes">
        {([9, 17] as const).map((i) => (
          <button key={i} aria-pressed={step === i} onClick={() => setStep(i)}>
            追踪第 {i} 步
          </button>
        ))}
      </div>
      <HistoryView step={step} surface={state} />
      <h3>纸心纵向伸缩</h3>
      <div className="body-line">
        原曲面 · 同角度推算 <b className={1 - old.c > 0.02 ? 'body-risk' : ''}>−{pct(1 - old.c)}</b>
      </div>
      <div className="body-line">
        重新分配弧长后{' '}
        <b>
          {centerChange < 0 ? '−' : '+'}
          {pct(Math.abs(centerChange))}
        </b>
      </div>
      <div className="square-compare">
        <button onClick={() => seek(timeOf(1.225))}>回到 68.91%</button>
        <button onClick={() => seek(report.end)}>到本次止点</button>
      </div>
      <h3>连续曲面检查</h3>
      <div className="body-line">
        厚度 <b>{gauge} mm</b>
      </div>
      <div className="body-line">
        实体主伸长比界
        <b>
          {(Math.floor(lower * 10000) / 10000).toFixed(4)} –{' '}
          {(Math.ceil(upper * 10000) / 10000).toFixed(4)}
        </b>
      </div>
      <div className="body-line">
        本区间全纸偏差上界<b>{(Math.ceil(span.drift * 100) / 100).toFixed(2)} mm</b>
      </div>
      <div className="body-line">
        本区间近邻判定半径<b>{(Math.floor(span.radius * 100) / 100).toFixed(2)} mm</b>
      </div>
      <div className="body-line">
        远处曲面分离检查<b>{span.far.toLocaleString('en')} 对</b>
      </div>
      <small>
        近处用曲率限制检查，远处比较同一时刻的空间距离。伸长比覆盖从展开至第 {span.i + 1}{' '}
        个区间末尾的整个纸体。厚度沿曲面法向量取。
      </small>
      <p className="body-note">
        <b>教程进度 {pct(report.end - 5)}</b>　这段未发现自交。纸角还没合拢，不能接到花瓣折。2%
        是几何筛查线，尚无实纸力学标定。
      </p>
      <details className="junction">
        <summary>粗网格会怎样影响读数？</summary>
        <p>以下把同一终点曲面拆成直边四面体。左侧为纸边格数和厚度层数，右侧为内部主伸长比。</p>
        {report.polys.map((r) => (
          <div key={r.n + '-' + r.layers} className="body-line">
            <small>
              {r.n} 格 × {r.layers} 层
            </small>
            <b>
              {r.min.toFixed(4)} – {r.max.toFixed(4)}
            </b>
          </div>
        ))}
        <p>
          浏览器用 96 格绘制，截线和上方伸长比用连续曲面计算。另对绘制网格的 {report.count}
          段直线插值复查，未检出外壳穿透。
        </p>
        <a href="?mode=prefold&step=6&baseline=1">查看原曲面</a>
      </details>
    </>
  )
}
