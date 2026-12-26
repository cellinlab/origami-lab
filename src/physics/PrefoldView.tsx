import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Focus, Pause, Play, RotateCcw } from 'lucide-react'
import { bend, creases, gauge, junction, limit, screen, type Bend } from './prefold.ts'
import { certificate, stop, witness, squareStart } from './squareStart.ts'
import { SquarePanel } from './SquarePanel.tsx'
export { loadSquare } from './SquarePanel.tsx'
import type { Square } from './square.ts'
import { Vector3 } from 'three'
import { prefoldScene } from './prefoldScene.ts'
import audit from './prefold-check.json' with { type: 'json' }
import './body.css'
import './prefold.css'

const percent = (v: number) => (v * 100 + 1e-10).toFixed(2) + '%'
const deg = (v: number) => ((Math.abs(v) * 180) / Math.PI).toFixed(1) + '°'
const intervals = audit.results.reduce((sum, r) => sum + r.intervals, 0)
const minGauge = Math.min(...audit.results.map((r) => r.minGauge))

function CrossSection({ p }: { p: Bend }) {
  const { w, h, angle } = p
  const sign = angle < 0 ? -1 : 1
  const extent = 2.55 * w
  const samples = [-extent, ...Array.from({ length: 121 }, (_, i) => w * (i / 60 - 1)), extent]
  function points(z: number) {
    return samples.map((s) => {
      const { b, height } = p.cross(s, z * sign)
      return [b, -height * sign].join(',')
    })
  }
  const upper = points(h / 2),
    lower = points(-h / 2)
  const a = p.cross(0, 0),
    unit = w / 100
  return (
    <svg
      viewBox={[-3.3 * w, -2.55 * w, 6.6 * w, 3.7 * w].join(' ')}
      role="img"
      aria-label="沿折线观察，内外表面按同一比例绘制"
    >
      <path
        d={'M' + upper.join(' L') + ' L' + lower.slice().reverse().join(' L') + 'Z'}
        fill="#be8561"
      />
      {[upper, lower].map((row, i) => (
        <polyline
          key={i}
          points={row.join(' ')}
          stroke={i === 0 ? '#db3a20' : '#272620'}
          fill="none"
          strokeWidth={unit * 1.6}
        />
      ))}
      <circle cx={a.b} cy={-a.height * sign} r={unit * 5} fill="#087a73" />
      <g transform={'translate(' + [-2.85 * w, 0.8 * w].join(' ') + ')'} fill="#655e53">
        <path d={'M0 0h' + w} stroke="currentColor" strokeWidth={2.5 * unit} />
        <text x={w * 1.13} y={unit * 5} fontSize={unit * 24}>
          {w.toFixed(3)} mm
        </text>
      </g>
    </svg>
  )
}
function Junction({ radius }: { radius: number }) {
  const [v, setV] = useState(1)
  const result = junction(5 + v, radius)
  return (
    <details className="junction">
      <summary>第 6 步的纸心为什么不能直接收拢？</summary>
      <svg viewBox="-11 -8 22 16" aria-label="沿各条折线分别布置圆弧所需的原纸区域">
        {result.widths.map(
          (w, i) =>
            w > 0 && (
              <g key={i} transform={'rotate(' + -i * 45 + ')'}>
                <rect x="0" y={-w} width="15" height={w * 2} fill="#136d69" opacity=".27" />
                <path d="M0 0H15" stroke="#136d69" strokeWidth=".04" strokeDasharray=".28 .15" />
              </g>
            ),
        )}
        <path
          d={
            'M0 0L' +
            [result.max * Math.cos(Math.PI / 8), -result.max * Math.sin(Math.PI / 8)].join(' ')
          }
          stroke="#d92814"
          strokeWidth=".14"
        />
        <circle r=".19" fill="#d92814" />
      </svg>
      <label>
        收拢进度 {Math.round(100 * v)}%
        <input
          type="range"
          min="0"
          max="1"
          step=".01"
          value={v}
          onChange={(e) => setV(e.currentTarget.valueAsNumber)}
        />
      </label>
      <p>
        深色处有多条折线共用同一块纸。红线沿夹角平分线量得重叠 {result.max.toFixed(2)}{' '}
        mm。这里量的是原纸上的区域，不能据此认定发生了空间穿透。
      </p>
    </details>
  )
}

function SquareInfo({ t }: { t: number }) {
  const frame = squareStart(t)
  const { lower, upper } = certificate(t)
  const cut = Array.from({ length: 181 }, (_, i) => {
    const { x, y, z } = frame.map(new Vector3(((i / 90 - 1) * 150) / Math.SQRT2, 0, 0))
    return [x, Math.sin(frame.a) * y - Math.cos(frame.a) * z].join(',')
  })
  return (
    <>
      <h2>
        收成双正方形<span>第 6 步 · 起始段</span>
      </h2>
      <div className="body-line">
        教程中本步进度 <b>{percent(t - 5)}</b>
      </div>
      <svg viewBox="-116 -26 232 54" aria-label="左右两个角与纸心所在的中面截线">
        <path d="M-106 0H106" stroke="#bab3a7" strokeDasharray="2 2" />
        <polyline fill="none" points={cut.join(' ')} stroke="#ca3728" strokeWidth="1.2" />
      </svg>
      <small>从左角经纸心到右角，虚线是初始位置</small>
      <h3>纸心开始抬起</h3>
      <p>六条折线共用一段光滑曲面。放大或侧看纸心，观察左右两角相对纸心的位置。</p>
      <div className="body-line">
        纸心纵向缩短 <b>{percent(1 - frame.c)}</b>
      </div>
      <div className="body-line">
        实体主伸长比范围{' '}
        <b>
          {lower.toFixed(4)} – {upper.toFixed(4)}
        </b>
      </div>
      <p>范围覆盖从展开到当前位置的整张纸，按连续曲面推算。</p>
      <p className="body-note">
        <b>仅验证开头 {percent(stop - 5)}</b>　继续沿用这张曲面，进度到 {percent(witness - 5)}{' '}
        时，单看纸心纵向缩短就已达到 2%。两者之间的范围尚未全部验证。
      </p>
    </>
  )
}

const startTime = (last: number) => {
  const t = Number(new URLSearchParams(location.search).get('step'))
  return t >= 1 && t <= 6 ? Math.min(t, last) : 1.32
}
export function PrefoldView({ field }: { field?: Square }) {
  const last = field?.end ?? stop
  const [time, setTime] = useState(() => startTime(last))
  const [magnified, setMagnified] = useState(false)
  const [heat, setHeat] = useState(false)
  const [play, setPlay] = useState(false)
  const [radius, setRadius] = useState(2)
  const [h, setH] = useState(gauge)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof prefoldScene> | null>(null)
  const baseline = radius === audit.radius && h === audit.gauge
  const end = limit(radius, h).contact?.[0] ?? (baseline ? last : 5)
  const t = Math.min(time, end)
  const detail = magnified && !!field && t === last && !play
  const surface = useMemo(() => (t > 5 ? field?.at(t) : undefined), [t, field])
  const p = useMemo(() => bend(Math.min(t, 5), radius, h), [t, radius, h])
  const { angle, flip, bound, i } = p
  const crease = creases[i]
  const stopped = end < 5 && t >= end
  useEffect(() => {
    const scene = prefoldScene(host.current!)
    view.current = scene
    return () => {
      scene.dispose()
      view.current = null
    }
  }, [])
  useEffect(() => {
    view.current?.paint(p, t, surface, heat, detail)
  }, [p, t, surface, heat, detail])
  useEffect(() => {
    if (!play) return
    let last = performance.now(),
      request = 0
    function next(now: number) {
      const dt = Math.min(100, now - last) / 3800
      last = now
      setTime((v) => Math.min(end, v + dt * (v >= 5 ? 0.22 : 1)))
      request = requestAnimationFrame(next)
    }
    request = requestAnimationFrame(next)
    return () => cancelAnimationFrame(request)
  }, [play, end])
  useEffect(() => {
    if (t >= end) setPlay(false)
  }, [end, t])
  function seek(v: number) {
    setPlay(false)
    setMagnified(false)
    setTime(Math.min(v, end))
  }
  function change(r: number, thickness: number) {
    setRadius(r)
    setH(thickness)
    seek(Math.min(t, limit(r, thickness).contact?.[0] ?? 5))
  }
  const state =
    t === last
      ? '几何止点'
      : t > 5
        ? '收拢中'
        : stopped
          ? '内表面塌缩'
          : t === 5
            ? '四次预折完成'
            : flip > 0 && flip < Math.PI
              ? '翻面中'
              : angle === 0
                ? '平纸'
                : Math.abs(angle) === Math.PI
                  ? '两侧平行'
                  : t < crease.start + crease.duration / 2
                    ? '合拢中'
                    : '展开中'
  return (
    <main className="body-lab prefold">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a href="?mode=prefold" aria-current="page">
            预折
          </a>
          <a href="?mode=round&step=9&joint=1">第 9 步</a>
          <a href="?mode=round&step=17&joint=1">第 17 步</a>
        </nav>
        <a className="mode" href={'?mode=rolling&step=' + t.toFixed(6)}>
          <ArrowLeft size={16} />
          返回轨迹
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div ref={host} className="body-canvas" />
          <div className="body-tool modes">
            {creases.map(({ start, duration }, j) => (
              <button
                key={j}
                aria-pressed={i === j && t <= 5}
                disabled={start > end}
                onClick={() => seek(start + duration / 2)}
              >
                第 {j + 2} 步
              </button>
            ))}
            {baseline && (
              <button aria-pressed={t > 5} onClick={() => seek(last)}>
                第 6 步
              </button>
            )}
          </div>
          <div className="body-tool views-body">
            <button
              aria-label={detail ? '恢复全纸视角' : t > 5 ? '侧看收拢' : '沿折线放大'}
              onClick={() => (detail ? setMagnified(false) : view.current?.focus())}
            >
              <Focus size={16} />
              {detail ? '全纸' : '侧看'}
            </button>
            <button
              aria-label={detail ? '重置局部视角' : '恢复全纸视角'}
              onClick={() => view.current?.reset()}
            >
              <RotateCcw size={16} />
            </button>
          </div>
          <div className="body-controls">
            <div className="shortcuts">
              <button onClick={() => seek(1)}>回到方纸</button>
              {t > 5 ? (
                <>
                  <button
                    onClick={() => {
                      setMagnified(false)
                      setTime(5)
                      setPlay(true)
                    }}
                  >
                    重看收拢
                  </button>
                  <button onClick={() => seek(5)}>回到展开</button>
                </>
              ) : (
                <>
                  <button onClick={() => seek(crease.start + crease.duration / 2)}>
                    {end < 5 ? '首次塌缩' : '对折到 180°'}
                  </button>
                  <button disabled={end < 5} onClick={() => seek(i + 2)}>
                    展开本折
                  </button>
                </>
              )}
            </div>
            <small>拖动旋转 · 滚轮缩放 · {t > 5 ? '侧看纸角收拢' : '侧看可放大弯曲处'}</small>
            <div>
              <button
                aria-label={play ? '暂停' : '播放预折'}
                onClick={() => {
                  setMagnified(false)
                  if (t >= end) setTime(1)
                  setPlay(!play)
                }}
              >
                {play ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <input
                aria-label="预折进度"
                type="range"
                min="1"
                max={baseline ? last : 5}
                step="any"
                value={t}
                onChange={(e) => seek(e.currentTarget.valueAsNumber)}
              />
              <b>{state}</b>
            </div>
          </div>
        </div>
        <div className="body-readings">
          {surface ? (
            <SquarePanel
              t={t}
              state={surface}
              heat={heat}
              detail={detail}
              magnify={() => {
                seek(last)
                setMagnified(!detail)
              }}
              toggle={() => {
                setMagnified(false)
                setHeat(!heat)
              }}
              seek={seek}
            />
          ) : t > 5 ? (
            <>
              <SquareInfo t={t} />
              <a className="measure-toggle" href="?mode=prefold&step=6">
                查看改进后的收拢
              </a>
            </>
          ) : (
            <>
              <h2>
                {crease.name}
                <span>第 {i + 2} 步</span>
              </h2>
              <div className="body-line">
                当前弯折角 <b>{deg(angle)}</b>
              </div>
              <CrossSection p={p} />
              <small>垂直折线的截面 · 绿点为纸心 · 红线为弯曲内侧</small>
              <div className="body-line">
                当前表面最大伸缩{' '}
                <b className={p.strain > screen ? 'body-risk' : ''}>{percent(p.strain)}</b>
              </div>
              <div className="body-line">
                180° 时两层净距 <b>{bound.gap < 0 ? '无法到达' : bound.gap.toFixed(3) + ' mm'}</b>
              </div>
              <h3>把纸压得更紧</h3>
              <label>
                纸厚 <b>{h.toFixed(3)} mm</b>
                <input
                  type="range"
                  min=".04"
                  max=".14"
                  step=".001"
                  value={h}
                  onChange={(e) => change(radius, e.currentTarget.valueAsNumber)}
                />
              </label>
              <div className="body-line">
                180° 时中面半径 <b>{radius.toFixed(4)} mm</b>
              </div>
              <div className="preset">
                {[2, 0.1, h / 2, 0.015].map((r, j) => (
                  <button key={j} aria-pressed={radius === r} onClick={() => change(r, h)}>
                    {['2 mm', '0.1 mm', '临界值', '过压'][j]}
                  </button>
                ))}
              </div>
              <p className="body-note">
                {bound.contact ? (
                  <>
                    <b>{stopped ? '已停在首次塌缩' : '存在塌缩风险'}</b>　弯到{' '}
                    {deg((Math.PI * 2 * radius) / h)} 时，内表面将缩到一条线。模拟在此停止。
                  </>
                ) : (
                  <>
                    <b>{bound.strain > screen ? '伸缩超出筛查线' : '圆弧内外表面未相穿'}</b>
                    　完全弯回时伸缩达 {percent(bound.strain)}。限制在 2% 内需半径至少{' '}
                    {bound.minRadius.toFixed(3)} mm。
                  </>
                )}
              </p>
              {!baseline && (
                <button className="measure-toggle" onClick={() => change(2, gauge)}>
                  恢复标称纸厚和 2 mm 半径
                </button>
              )}
            </>
          )}
          <h3>这张纸能留下折痕吗？</h3>
          <p>这里计算弯回、展开和翻面。纸张完全恢复原状，尚未模拟压痕后的永久变形。</p>
          {baseline ? (
            <p className="pre-audit">
              {field ? '前四次预折' : '原曲面与预折'}由两套检测复查{' '}
              {field ? intervals - audit.results.at(-1)!.intervals : intervals}{' '}
              段直线插值，未检出穿透。网格厚度下界 {minGauge.toFixed(6)}{' '}
              mm，低于标称值，严格验收未通过。
            </p>
          ) : (
            <p className="pre-audit">自选参数按圆弧公式计算，未运行网格复查。</p>
          )}
          <Junction radius={radius} />
        </div>
      </div>
    </main>
  )
}
