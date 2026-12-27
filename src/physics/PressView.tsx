import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Focus, Pause, Play, RotateCcw } from 'lucide-react'
import { Vector3 } from 'three'
import { HistoryView } from './HistoryView.tsx'
import { bend, gauge, screen } from './prefold.ts'
import { prefoldScene } from './prefoldScene.ts'
import { displayTrack, locateLayers, sectionPath } from './press.ts'
import { decodePress, skinPair, type Square, type SquareState } from './square.ts'
import { verifyHash } from './playback.ts'
import before from './square.json' with { type: 'json' }
import report from './press.json' with { type: 'json' }

const { count, spacing: gap, spans, samples } = report
const radius = 150 / Math.SQRT2
const tips = [
  new Vector3(radius, 0),
  new Vector3(-radius, 0),
  new Vector3(0, radius),
  new Vector3(0, -radius),
]
const up = (v: number) => (Math.ceil(v * 100) / 100).toFixed(2)
export async function loadPress() {
  async function read(name: string, digest: string) {
    const response = await fetch('./physics/' + name + '.bin')
    if (!response.ok) throw Error('missing ' + name)
    const data = await response.arrayBuffer()
    await verifyHash(data, digest)
    return data
  }
  const [original, bytes] = await Promise.all([
    read('square', before.hash),
    read('press', report.hash),
  ])
  const field = decodePress(original, bytes)
  if (
    report.predecessor !== before.hash ||
    field.inc !== report.angle ||
    field.cells !== report.cells ||
    field.count !== count ||
    gauge !== report.gauge ||
    screen !== report.screen
  )
    throw Error('press metadata')
  return field
}

function StackSection({ surface, path }: { surface: SquareState; path: string }) {
  const [index, setIndex] = useState(0)
  const probe = report.windows[index]
  const hits = locateLayers(surface, report.cells, probe)
  return (
    <>
      <h3>内侧两层收到哪里了</h3>
      <div className="preset axes">
        {report.windows.map((w, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
            距中线 {w.x} mm
          </button>
        ))}
      </div>
      <svg
        viewBox="-30 -15 60 30"
        role="img"
        aria-label={'中部截面，距中线 ' + probe.x + ' 毫米处有 ' + hits.length + ' 层'}
      >
        <path d="M0 -15V15" stroke="#c3bbae" strokeWidth=".25" strokeDasharray="1 1" />
        <path d={path} stroke="#53453c" fill="none" strokeWidth=".23" strokeLinecap="round" />
        <path d={'M' + probe.x + ' -15V15'} stroke="#128481" strokeWidth=".3" />
        {hits.map((hit, i) => (
          <circle key={i} cx={probe.x} cy={-hit.z} r=".43" fill="#cc331e" />
        ))}
      </svg>
      <div className="body-line">
        压合全程 / 教程目标<b className={index === 0 ? 'body-risk' : ''}>{hits.length} 层 / 4 层</b>
      </div>
      <small>
        从纸张侧面看中段截线，绿线穿过的纸层由上到下为{' '}
        {hits.map((h) => (h.sign > 0 ? '正面' : '反面')).join('、')} 朝上。读数覆盖测线周围边长{' '}
        {2 * probe.radius} mm 的区域。
      </small>
      <p>
        {index === 0
          ? '两片内层还没到达这里，双正方形仍未合拢。'
          : '这里已经有四层，内外层次序在压合过程中保持不变。'}
      </p>
    </>
  )
}
function HeightChart({ q }: { q: number }) {
  const x = (v: number) => 39 + 240 * v
  const y = (h: number) => 18 + 8 * (47 - h)
  const cx = x(q)
  const k = Math.round(q * count)
  return (
    <svg
      className="press-chart"
      viewBox="0 0 300 130"
      role="img"
      aria-label="整张纸的高度上界从 46.16 毫米降至 37.71 毫米"
    >
      {[46, 42, 38].map((v) => (
        <g key={v}>
          <text x="10" y={y(v) + 4}>
            {v}
          </text>
          <line x1="39" x2="279" y1={y(v)} y2={y(v)} />
        </g>
      ))}
      <polyline
        points={samples
          .map((_, i) =>
            [x(i / count), y(i ? spans[i - 1].extent : before.spans.at(-1)!.extent)].join(','),
          )
          .join(' ')}
      />
      <line className="cursor" x1={cx} x2={cx} y1="13" y2="100" />
      <circle
        cx={x(k / count)}
        cy={y(k ? spans[k - 1].extent : before.spans.at(-1)!.extent)}
        r="4"
      />
      <text x="39" y="118">
        压合开始
      </text>
      <text textAnchor="end" x="279" y="118">
        止点
      </text>
    </svg>
  )
}

export function PressView({ field }: { field: Square }) {
  const [q, setQ] = useState(0)
  const [play, setPlay] = useState(false)
  const [detail, setDetail] = useState(false)
  const [heat, setHeat] = useState(false)
  const [step, setStep] = useState<9 | 17>(() =>
    new URLSearchParams(location.search).get('trace') === '17' ? 17 : 9,
  )
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof prefoldScene> | null>(null)
  const display = useMemo(() => displayTrack(field, report.mesh.n), [field])
  const surface = useMemo(() => field.at(q), [q, field])
  const sheet = useMemo(() => display(q), [q, display])
  const section = useMemo(() => sectionPath(sheet), [sheet])
  const r = spans[surface.index]
  const [left, right, top, bottom] = tips.map((p) => surface.map(p))
  const pair = skinPair(surface, gap.uv, gap.sides)
  const phase = q * count
  const index = Math.round(phase)
  const knot = Math.abs(phase - index) < 1e-10
  const extent = knot ? (index ? spans[index - 1].extent : before.spans.at(-1)!.extent) : r.envelope
  const firstPaint = useRef(true)
  useEffect(() => {
    const scene = prefoldScene(host.current!, 1.85)
    view.current = scene
    firstPaint.current = true
    return () => {
      scene.dispose()
      view.current = null
    }
  }, [])
  useEffect(() => {
    const scene = view.current!
    scene.paint(bend(5, 2), before.end, surface, heat, detail, sheet, gap)
    if (firstPaint.current) {
      scene.focus()
      firstPaint.current = false
    }
  }, [sheet, surface, detail, heat])
  useEffect(() => {
    if (!play) return
    let frame = 0,
      last = performance.now()
    function tick(now: number) {
      const delta = Math.max(0, Math.min(100, now - last)) / 10600
      last = now
      setQ((v) => Math.min(1, v + delta))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [play])
  useEffect(() => {
    if (q >= 1) setPlay(false)
  }, [q])
  function seek(t: number) {
    setPlay(false)
    setDetail(false)
    setQ(t)
  }
  function magnify() {
    seek(gap.at)
    setDetail(!detail)
  }
  return (
    <main className="body-lab prefold">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a aria-current="page" href="?mode=prefold&step=6&press=1">
            压合
          </a>
          <a href="?mode=round&step=9&joint=1">第 9 步</a>
          <a href="?mode=round&step=17&joint=1">第 17 步</a>
        </nav>
        <a className="mode" href={'?mode=prefold&step=6&trace=' + step}>
          <ArrowLeft size={16} />
          返回收拢
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div ref={host} className="body-canvas" />
          <div className="body-tool modes">
            <button
              aria-pressed={!detail && !heat}
              onClick={() => {
                setDetail(false)
                setHeat(false)
              }}
            >
              纸张
            </button>
            <button
              aria-pressed={heat && !detail}
              onClick={() => {
                setDetail(false)
                setHeat(true)
              }}
            >
              偏差
            </button>
            <button aria-pressed={detail} onClick={magnify}>
              间隙
            </button>
          </div>
          <div className="body-tool views-body">
            <button onClick={() => (detail ? setDetail(false) : view.current?.focus())}>
              <Focus size={16} />
              {detail ? '全纸' : '侧看'}
            </button>
            <button aria-label="重置视角" onClick={() => view.current?.reset()}>
              <RotateCcw size={16} />
            </button>
          </div>
          <div className="body-controls">
            <div className="shortcuts">
              <button onClick={() => seek(0)}>起点</button>
              <button
                disabled={q === 0}
                onClick={() => seek(Math.max(0, Math.ceil(phase - 1e-10) - 1) / count)}
              >
                上一帧
              </button>
              <button
                disabled={q === 1}
                onClick={() => seek(Math.min(count, Math.floor(phase + 1e-10) + 1) / count)}
              >
                下一帧
              </button>
              <button onClick={() => seek(1)}>止点</button>
            </div>
            <small>
              {detail
                ? '蓝线连接纸层 · 已放大局部'
                : heat
                  ? '绿色到红色表示偏离教程目标的距离增大'
                  : '拖动旋转 · 滚轮缩放 · 侧看纸层'}
            </small>
            <div>
              <button
                aria-label={play ? '暂停' : '播放压合'}
                onClick={() => {
                  setDetail(false)
                  if (q >= 1) setQ(0)
                  setPlay(!play)
                }}
              >
                {play ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <input
                aria-label="压合进度"
                type="range"
                min="0"
                max="1"
                step="any"
                value={q}
                onChange={(e) => seek(e.currentTarget.valueAsNumber)}
              />
              <b>{q === 1 ? '压合止点' : (q * 100).toFixed(2) + '%'}</b>
            </div>
          </div>
        </div>
        <div className="body-readings">
          <h2>
            压低拱顶<span>第 6 步 · 续段</span>
          </h2>
          <div className="body-line">
            整纸高度上界<b>{up(extent)} mm</b>
          </div>
          <HeightChart q={q} />
          <small>
            沿收拢方向量两侧纸面。曲线连接各帧上界，帧间读数覆盖整个小区间。压合进度单独计时。
          </small>
          <div className="body-line">
            左右纸角间距<b>{left.distanceTo(right).toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            上下纸角间距<b>{top.distanceTo(bottom).toFixed(2)} mm</b>
          </div>
          <StackSection surface={surface} path={section} />
          <h3>纸层最窄间隙</h3>
          <div className="body-line">
            压合全程
            <b>
              {gap.minimum} – {(Math.ceil(gap.separation * 1e5) / 1e5).toFixed(5)} mm
            </b>
          </div>
          <div className="body-line">
            同一对点此刻相距<b>{pair.separation.toFixed(5)} mm</b>
          </div>
          <button className="chart-toggle" aria-pressed={detail} onClick={magnify}>
            {detail ? '返回整张纸' : '放大间隙 · 第 23 与 24 帧之间'}
          </button>
          <p>
            只比较原纸上相距至少 {gap.cutoff} mm 的区域。蓝线两端在原纸上相距 {gap.rest.toFixed(2)}{' '}
            mm，放大时只显示各自周围 0.64 mm 的纸面。
          </p>
          <div className="preset axes">
            {([9, 17] as const).map((i) => (
              <button key={i} aria-pressed={step === i} onClick={() => setStep(i)}>
                追踪第 {i} 步
              </button>
            ))}
          </div>
          <HistoryView
            step={step}
            surface={surface}
            pressBound={report.trace.find((v) => v.step === step)!.bound}
          />
          <h3>连续检查</h3>
          <div className="body-line">
            纸厚假设<b>{gauge} mm</b>
          </div>
          <div className="body-line">
            当前区间
            <b>
              {r.i + 1} / {count}
            </b>
          </div>
          <div className="body-line">
            全纸位置偏差上界<b>{up(r.drift)} mm</b>
          </div>
          <p>
            连续曲面的主伸长比在 0.98 到 1.02 之间。显示网格每边 {report.mesh.n}{' '}
            格，另做逐段碰撞检查。间隙与转角按曲面计算。
          </p>
          <p className="body-note">
            <b>仍未压平。</b> 止点整纸高度至少{' '}
            {(Math.floor(samples.at(-1)!.height * 100) / 100).toFixed(2)} mm。2%
            是几何筛查线，纸材和压力尚未标定。
          </p>
        </div>
      </div>
    </main>
  )
}
