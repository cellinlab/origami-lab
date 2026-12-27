import { useState, useRef, useEffect, useMemo } from 'react'
import { ArrowLeft, Pause, Play, ChevronLeft, ChevronRight } from 'lucide-react'
import { doubleFlat, inspectRoll, axes, sharedBand, rollSteps, frontStop } from './rollBack.ts'
import { land, crossSection, reaction, over, pitch } from './rollProfile.ts'
import { perTurn } from './sequence.ts'
import { kamiGauge } from './kami.ts'
import { readMarks, oldTurn } from './spineProbe.ts'
import { rollScene } from './rollScene.ts'
import './body.css'
import './corner.css'
import './petal.css'
import './roll.css'

const front = perTurn + 3 * rollSteps,
  end = front + 3 * rollSteps
const marks = [
  [0, '平纸'],
  [perTurn, '合中缝'],
  [frontStop, '预折'],
  [front - rollSteps, '展开'],
  [front, '9 提角'],
  [end, '10 背面'],
] as const
const pathText = (pts: number[][]) => pts.map((p) => p.join(',')).join(' ')
function Strip({ t, u, setU }: { t: number; u: number; setU: (v: number) => void }) {
  const curve = useMemo(() => crossSection(t), [t])
  const profile = useMemo(() => {
    const mid = Array.from({ length: 401 }, (_, i) => curve(-12 + (32 * i) / 400))
    const left = Math.min(...mid.map((p) => p.v)),
      right = Math.max(...mid.map((p) => p.v))
    const hi = Math.max(...mid.map((p) => p.d)),
      lo = Math.min(...mid.map((p) => p.d))
    const sc = Math.min(280 / (right - left), 94 / Math.max(0.001, hi - lo))
    function pos({ v, d }: (typeof mid)[number]) {
      return [150 + (v - (right + left) / 2) * sc, 60 - (d - (lo + hi) / 2) * sc]
    }
    const h = kamiGauge / 2
    const edge = (z: number) => mid.map((_, i) => pos(curve(-12 + (32 * i) / 400, z)))
    return {
      pos,
      points: pathText([...edge(-h), ...edge(h).reverse()]),
      line: pathText(mid.map(pos)),
    }
  }, [curve])
  const [x, y] = profile.pos(curve(u))
  const reactionAt = reaction(u, t)
  const px = (s: number) => 12 + (276 * s) / land
  const py = (v: number) => 48 - 13 * v
  const loads = Array.from({ length: 501 }, (_, i) => {
    const s = (i * land) / 500
    return [px(s), py(reaction(s, t).pressure)]
  })
  return (
    <>
      <svg role="img" aria-label="白线处的折痕横截面，横纵等比例" viewBox="0 0 300 120">
        <polygon points={profile.points} fill="#087b73" stroke="#195a5b" strokeWidth=".45" />
        <polyline points={profile.line} stroke="#16756e" strokeWidth=".65" fill="none" />
        <circle cx={x} cy={y} r="4" fill="#4e2a88" stroke="white" />
      </svg>
      <div className="body-line">
        <span>局部最大转角</span>
        <b>{(((Math.PI + over) * t * 180) / Math.PI).toFixed(1)}°</b>
      </div>
      <div className="body-line">
        <span>转回后的角度</span>
        <b>{(180 * t).toFixed(1)}°</b>
      </div>
      <h3>哪里需要托住纸？</h3>
      <p>沿原纸横向移动紫点。零线上下代表从纸的两面施力。</p>
      <svg role="img" aria-label="沿材料坐标的法向线载荷除以纸带弯曲刚度" viewBox="0 0 300 100">
        <path d="M12 48H288" stroke="#aea79e" strokeDasharray="4 3" />
        <polyline points={pathText(loads)} fill="none" stroke="#ac492a" strokeWidth="1.4" />
        <path d={'M' + px(u) + ' 4V91'} stroke="#624693" opacity=".7" />
        <circle r="3.5" fill="#4e2a88" cx={px(u)} cy={py(reactionAt.pressure)} />
      </svg>
      <input
        type="range"
        min="0"
        max={land}
        step=".01"
        value={u}
        onChange={(e) => setU(+e.target.value)}
        aria-label="折痕横向位置"
      />
      <div className="body-line">
        <span>{u.toFixed(2)} mm</span>
        <b>{reactionAt.pressure.toFixed(3)} mm⁻³</b>
      </div>
      <p>
        曲线给出理想弹性纸带的法向线载荷除以弯曲刚度。真实纸的压痕历史和刚度待测，数值不能直接换算成夹具推力。
      </p>
    </>
  )
}

const common = sharedBand(50, 55)
const previous = oldTurn(0, kamiGauge)
const percent = (x: number) => (100 * x).toFixed(2) + '%'
function Width() {
  const [l, setL] = useState(40)
  const rows = [doubleFlat(0, l), doubleFlat(1, l)]
  const pos = (t: number) => 185 + 12 * t
  const half = doubleFlat(0, 40)!.width / 2
  return (
    <>
      <h3>两片纸够宽，能一起折吗？</h3>
      <p>
        在背面提角的终点，沿收窄方向量到 {l}{' '}
        mm。绿色代表两层平贴的范围，虚框是以教程折线为中心、保持层距时至少需要的 5.92 mm。
      </p>
      <svg role="img" aria-label="两层平贴的可用宽度与同心弯折需要的纸宽" viewBox="0 0 300 96">
        <path d="M185 9V80" stroke="#6a6052" strokeDasharray="2 2" />
        {rows.map((q, i) => (
          <g key={i} transform={'translate(0 ' + (12 + 36 * i) + ')'}>
            <text y="15" x="9" fontSize="11">
              {i ? '背' : '正'}
            </text>
            {q && (
              <rect x={pos(q.lo)} y="3" height="16" rx="2" width={q.length * 12} fill="#17786d" />
            )}
            <rect
              x={pos(-half)}
              width={half * 24}
              height="22"
              fill="none"
              stroke="#c2532d"
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
            <text y="15" x="291" fontSize="11" textAnchor="end">
              {q ? q.length.toFixed(2) + ' mm' : '无'}
            </text>
          </g>
        ))}
        <text x="185" y="91" textAnchor="middle" fontSize="10">
          折线
        </text>
      </svg>
      <input
        aria-label="收窄检查位置"
        type="range"
        min="20"
        max="60"
        step=".5"
        value={l}
        onChange={(e) => setL(+e.target.value)}
      />
      <div className="landmarks">
        {[40, 50, 55].map((n) => (
          <button key={n} aria-pressed={l === n} onClick={() => setL(n)}>
            {n} mm
          </button>
        ))}
      </div>
      <p>
        {rows.some((q) => !q || q.length < q.width)
          ? '至少一侧连总宽都不够。'
          : rows.some((q) => q && q.centered < q.width)
            ? '两侧总宽都够，但平贴区偏向折线一侧。'
            : '两侧的平贴区都能覆盖虚框。'}
        这个检查只针对已贴平的两层沿同心半圆一起弯折。
      </p>
      {common && (
        <p>
          仅看 50 至 55 mm 这一段。把虚框向左移 {Math.abs(common.shift).toFixed(2)}{' '}
          mm，两侧都能放下，最窄处每边余 {common.margin.toFixed(2)} mm。还需处理弯折时的错层滑动。
        </p>
      )}
    </>
  )
}
export function RollView() {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof rollScene> | null>(null)
  const [k, jump] = useState(front),
    [play, toggle] = useState(false)
  const [u, setU] = useState(0.28),
    [radius, select] = useState(40)
  const side = k > front ? 1 : 0
  const read = inspectRoll(k, side, radius)
  const marks17 = readMarks(read.at, kamiGauge)
  const go = (v: number, start = false) => {
    jump(v)
    toggle(start)
  }
  useEffect(() => {
    const v = rollScene(host.current!)
    view.current = v
    return () => {
      v.dispose()
      view.current = null
    }
  }, [])
  useEffect(() => {
    view.current?.update(read.step, side, u)
  }, [read.step, side, u])
  useEffect(() => {
    if (!play) return
    const timer = setInterval(() => jump((v) => Math.min(v + 1, end)), 75)
    return () => clearInterval(timer)
  }, [play])
  useEffect(() => {
    if (k === end) toggle(false)
  }, [k])
  return (
    <main className="body-lab corner petal roll">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折痕截面
        </h1>
        <nav>
          <a href="?mode=guide">收窄</a>
          <a aria-current="page" href="?mode=roll">
            回弯
          </a>
          <a href="?mode=kami">整纸</a>
          <a href="?mode=kami&step=17">折喙</a>
        </nav>
        <a className="mode" href={side ? '?step=10' : '?step=9'}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div ref={host} className="body-canvas" />
          <div className="body-tool modes">
            <button onClick={() => go(0, true)}>重播</button>
            <button onClick={() => go(front - rollSteps, true)}>从提角看</button>
          </div>
          <div className="body-tool views-body">
            {['斜看', '侧看', '沿折线'].map((s, i) => (
              <button key={s} onClick={() => view.current?.aim(i, side)}>
                {s}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>72 μm · 颈侧纸角 · 拖动旋转，滚轮缩放</small>
            <div>
              <button
                aria-label={play ? '暂停' : '播放'}
                onClick={() => go(k === end ? 0 : k, !play)}
              >
                {play ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button aria-label="上一帧" disabled={k === 0} onClick={() => go(k - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                min="0"
                max={end}
                value={k}
                onChange={(e) => go(+e.target.value)}
                aria-label="纸角试折进度"
              />
              <button aria-label="下一帧" disabled={k === end} onClick={() => go(k + 1)}>
                <ChevronRight size={16} />
              </button>
              <span>
                {k} / {end}
              </span>
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>
            弯过去，再弯回来<span>{side ? '背面' : '正面'}</span>
          </h2>
          <p>深蓝纸带先弯过半圈，黄色纸带再朝相反方向弯。绿色纸边靠近底层，折痕仍然留着圆弧。</p>
          <div className="landmarks">
            {marks.map(([v, s]) => (
              <button key={v} onClick={() => go(v)} aria-pressed={k === v}>
                {s}
              </button>
            ))}
          </div>
          <h3>白线处的截面</h3>
          {k < perTurn ? (
            <p>中缝尚未合上。选「预折」查看斜折的截面。</p>
          ) : (
            <>
              <p>
                截面等比例显示。
                {read.t === 1
                  ? '末端两片纸平行，截线处表面之间约剩 ' +
                    Math.round((pitch - kamiGauge) * 1000) +
                    ' μm。'
                  : '观察末端靠近底层的过程。'}
              </p>
              <Strip t={read.t} u={u} setU={setU} />
            </>
          )}
          <h3>第 17 步的两个白点</h3>
          <p>白点透过纸面显示。追踪原纸上同样的两个位置，比较这一帧与旧路径开始内翻时的变形。</p>
          <table>
            <thead>
              <tr>
                <th>位置</th>
                <th>纸背压缩</th>
                <th>纸面伸长</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>当前帧</th>
                <td>{percent(marks17.compression)}</td>
                <td>{percent(marks17.extension)}</td>
              </tr>
              <tr>
                <th>
                  <a href="?mode=kami&step=17&pose=open">旧折喙 ↗</a>
                </th>
                <td>{percent(previous.compression)}</td>
                <td>{percent(previous.extension)}</td>
              </tr>
            </tbody>
          </table>
          <p>这两段试验没有相连。回弯止于第 10 步，尚未验证新的折喙动作。</p>
          <h3>纸边仍有偏差</h3>
          <p>
            把折线方向从 22.5° 改成 {axes[side].degrees}°。沿原纸边从尖端量 {radius}{' '}
            mm，对照两种截面合拢后到中线的投影距离。
          </p>
          <input
            aria-label="纸边测点距尖端距离"
            type="range"
            min="40"
            max="63"
            step="1"
            value={radius}
            onChange={(e) => select(+e.target.value)}
          />
          <div className="body-line">
            <span>原半圆</span>
            <b>{side ? '7.10' : '6.25'} mm</b>
          </div>
          <div className="body-line">
            <span>回弯后</span>
            <b>{inspectRoll(end, side, radius).lateral.toFixed(2)} mm</b>
          </div>
          <Width />
          <div className="body-note">
            <b>裁片试验，尚未接入整纸</b>
            <p>折线有偏转，纸边没有完全对齐。这里止于背面提角。折喙还需要检验后续收窄和翻折。</p>
          </div>
        </div>
      </div>
    </main>
  )
}
