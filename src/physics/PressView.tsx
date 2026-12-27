import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Focus, Pause, Play, RotateCcw } from 'lucide-react'
import { archWitness, symmetricHeightBound } from './arch.ts'
import { cornerSpread, paperCorners } from './corners.ts'
import { HistoryView } from './HistoryView.tsx'
import { bend, gauge, screen } from './prefold.ts'
import { prefoldScene } from './prefoldScene.ts'
import { displayTrack, locateLayers, sectionPath, pinchProbe } from './press.ts'
import { decodePress, skinPair, type Square, type SquareState } from './square.ts'
import { verifyHash } from './playback.ts'
import before from './square.json' with { type: 'json' }
import pressing from './press.json' with { type: 'json' }
import guided from './guide.json' with { type: 'json' }

const guide = new URLSearchParams(location.search).get('guide') === '1'
const report = guide ? guided : pressing

const { count, spacing: gap, spans, samples } = report
const alignStart = 48
const lowerStart = 64
const floorHeight = (v: number) => (Math.floor(v * 100) / 100).toFixed(2)
const minimumHeight = symmetricHeightBound()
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
    read(guide ? 'guide' : 'press', report.hash),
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

function StackSection({
  surface,
  path,
  phase,
  seek,
}: {
  surface: SquareState
  path: string
  phase: number
  seek: (q: number) => void
}) {
  const [index, setIndex] = useState(0)
  const x = report.windows[index].x
  const probe = report.windows.find((w) => w.x === x && phase >= w.begin && phase <= w.end)
  const hits = probe ? locateLayers(surface, report.cells, probe) : []
  const changing = guide && index === 0
  const entry = guided.windows[2].begin
  return (
    <>
      <h3>内侧两层收到哪里了</h3>
      <div className="preset axes">
        {report.windows.slice(0, 2).map((w, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
            距中线 {w.x} mm
          </button>
        ))}
      </div>
      <svg
        viewBox="-30 -15 60 30"
        role="img"
        aria-label={
          '中部截面，距中线 ' +
          x +
          (probe ? ' 毫米处有 ' + hits.length + ' 层' : ' 毫米处内层正在经过')
        }
      >
        <path d="M0 -15V15" stroke="#c3bbae" strokeWidth=".25" strokeDasharray="1 1" />
        <path d={path} stroke="#53453c" fill="none" strokeWidth=".23" strokeLinecap="round" />
        <path d={'M' + x + ' -15V15'} stroke="#128481" strokeWidth=".3" />
        {hits.map((hit, i) => (
          <circle key={i} cx={x} cy={-hit.z} r=".43" fill="#cc331e" />
        ))}
      </svg>
      <div className="body-line">
        {changing ? '本段' : '压合全程'} / 教程目标
        <b className={hits.length !== 4 ? 'body-risk' : ''}>
          {probe ? hits.length + ' 层' : '过渡中'} / 4 层
        </b>
      </div>
      {probe ? (
        <small>
          从纸张侧面看中段截线，绿线穿过的纸层由上到下为{' '}
          {hits.map((h) => (h.sign > 0 ? '正面' : '反面')).join('、')} 朝上。读数覆盖测线周围边长{' '}
          {2 * probe.radius} mm 的区域。
        </small>
      ) : (
        <small>
          内折边正在经过绿线，测区内的层数可能不同。这一段只显示截线，不给出统一层数。整纸碰撞检测仍覆盖全程。
        </small>
      )}
      {changing ? (
        <>
          <div className="square-compare">
            <button onClick={() => seek(guided.windows[0].end / count)}>内层到达前</button>
            <button onClick={() => seek(entry / count)}>查看四层</button>
          </div>
          <p>第 {entry} 帧起，这里保持四层。只压低拱顶时，同一位置始终只有两层。</p>
        </>
      ) : (
        <p>
          {index === 0
            ? '两片内层还没到达这里，双正方形仍未合拢。'
            : '这里已经有四层，内外层次序在压合过程中保持不变。'}
        </p>
      )}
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
      aria-label={'整张纸的高度上界从 46.16 毫米降至 ' + up(spans.at(-1)!.extent) + ' 毫米'}
    >
      {[46, 42, 38].map((v) => (
        <g key={v}>
          <text x="10" y={y(v) + 4}>
            {v}
          </text>
          <line x1="39" x2="279" y1={y(v)} y2={y(v)} />
        </g>
      ))}
      {guide && (
        <>
          <rect
            x={x(lowerStart / count)}
            y="13"
            width={x(1) - x(lowerStart / count)}
            height="87"
            fill="#008d7d"
            opacity=".09"
          />
          <text textAnchor="middle" x={x((1 + lowerStart / count) / 2)} y="30">
            再压低
          </text>
        </>
      )}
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
  const [q, setQ] = useState(() =>
    new URLSearchParams(location.search).get('end') === '1' ? 1 : 0,
  )
  const [play, setPlay] = useState(false)
  const [detail, setDetail] = useState<false | 'minimum' | 'pinch'>(false)
  const pinch = detail === 'pinch'
  const probe = pinch ? pinchProbe : gap
  const [corners, setCorners] = useState(
    () => new URLSearchParams(location.search).get('corners') === '1',
  )
  const [measure, setMeasure] = useState(
    () => guide && new URLSearchParams(location.search).get('arch') === '1',
  )
  const [heat, setHeat] = useState(false)
  const [step, setStep] = useState<9 | 17>(() =>
    new URLSearchParams(location.search).get('trace') === '17' ? 17 : 9,
  )
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof prefoldScene> | null>(null)
  const display = useMemo(() => displayTrack(field, report.mesh.n), [field])
  const surface = useMemo(() => field.at(q), [q, field])
  const sheet = useMemo(() => display(q), [q, display])
  const arch = useMemo(
    () => (measure && !corners && !detail ? archWitness(sheet, surface) : undefined),
    [measure, corners, detail, sheet, surface],
  )
  const section = useMemo(() => sectionPath(sheet), [sheet])
  const r = spans[surface.index]
  const spread = cornerSpread(paperCorners(surface))
  const pair = skinPair(surface, probe.uv, probe.sides)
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
    scene.paint(bend(5, 2), before.end, surface, heat, !!detail, sheet, probe, corners, arch)
    if (firstPaint.current) {
      if (!corners) scene.focus()
      firstPaint.current = false
    }
  }, [sheet, surface, detail, heat, corners, probe, arch])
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
  function inspectHeight(t: number) {
    seek(t)
    setHeat(false)
    setCorners(false)
    setMeasure(true)
  }
  function focusCorners(t: number) {
    seek(t)
    setHeat(false)
    setMeasure(false)
    setCorners(true)
  }
  function magnify(which: 'minimum' | 'pinch') {
    if (detail === which) {
      setDetail(false)
      return
    }
    setCorners(false)
    setMeasure(false)
    seek(which === 'pinch' ? pinchProbe.knot / count : gap.at)
    setDetail(which)
  }
  return (
    <main className="body-lab prefold">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a
            aria-current="page"
            href={guide ? '?mode=prefold&step=6&press=1&guide=1' : '?mode=prefold&step=6&press=1'}
          >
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
              aria-pressed={!corners && !detail && !heat && !arch}
              onClick={() => {
                setDetail(false)
                setCorners(false)
                setMeasure(false)
                setHeat(false)
              }}
            >
              纸张
            </button>
            <button
              aria-pressed={heat && !detail}
              onClick={() => {
                setDetail(false)
                setCorners(false)
                setMeasure(false)
                setHeat(true)
              }}
            >
              偏差
            </button>
            <button
              aria-pressed={corners}
              onClick={() => (corners ? setCorners(false) : focusCorners(q))}
            >
              四角
            </button>
            <button aria-pressed={detail === 'minimum'} onClick={() => magnify('minimum')}>
              间隙
            </button>
          </div>
          <div className="body-tool views-body">
            <button
              onClick={() =>
                detail ? setDetail(false) : corners ? setCorners(false) : view.current?.focus()
              }
            >
              <Focus size={16} />
              {detail || corners ? '全纸' : '侧看'}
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
              {arch
                ? '绿线量两处纸面的高度差 · 拖动旋转'
                : pinch
                  ? '修正后 · 原干涉点相距 ' + pair.separation.toFixed(4) + ' mm'
                  : detail
                    ? '蓝线连接纸层 · 已放大局部'
                    : corners
                      ? '蓝点标左右角 · 绿点标上下角 · 可旋转'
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
            {guide ? '引导内层' : '压低拱顶'}
            <span>第 6 步 · 续段</span>
          </h2>
          <div className="body-line">
            整纸高度上界<b>{up(extent)} mm</b>
          </div>
          <HeightChart q={q} />
          {guide && <a href="?mode=corner&step=9">继续观察翼尖和颈尖</a>}
          <p>
            <a href="?mode=petal">从压低前试折花瓣</a>
          </p>
          {guide && (
            <>
              <div className="square-compare">
                <button onClick={() => inspectHeight(lowerStart / count)}>压低前</button>
                <button onClick={() => inspectHeight(1)}>压低后</button>
              </div>
              <button
                className="chart-toggle"
                aria-pressed={!!arch}
                onClick={() => (arch ? setMeasure(false) : inspectHeight(q))}
              >
                {arch ? '隐藏高度尺' : '侧看整纸高度'}
              </button>
              {arch && (
                <>
                  <div className="body-line">
                    此刻高度范围
                    <b>
                      {floorHeight(arch.lower)} – {up(extent)} mm
                    </b>
                  </div>
                  <small>绿线按两处连续曲面上的点的投影差给出下界，上界覆盖整张纸。</small>
                  <div className="body-line">
                    第 {r.i} 至 {r.i + 1} 帧<b>{r.heightRate < 0 ? '全段下降' : '未确认单调'}</b>
                  </div>
                  <small>
                    收角时纸拱曾升高。第 {lowerStart} 帧起，连续曲面在每两帧之间都在降低。
                  </small>
                </>
              )}
              <details className="arch-limit">
                <summary>四层叠好能有多薄？</summary>
                <p>
                  四层平纸厚 {(4 * gauge).toFixed(3)}{' '}
                  mm。折弯处还要留空间。在这条对称路径中，若厚度不变、两侧伸缩都不超过
                  2%，整纸高度至少 {floorHeight(minimumHeight)}{' '}
                  mm。这个下界不能预测纸会在哪里停下，也不适用于已压密的折痕。
                </p>
              </details>
            </>
          )}
          <a
            className="press-link"
            href={
              '?mode=prefold&step=6&press=1&guide=' +
              (guide ? 0 : 1) +
              '&trace=' +
              step +
              (q === 1 ? '&end=1' : '')
            }
          >
            {guide ? '对照只压低拱顶' : '改用内层引导'}
            {q === 1 ? ' · 对比止点' : ' · 从共同起点看'} →
          </a>
          <small>
            沿收拢方向量两侧纸面。曲线连接各帧上界，帧间读数覆盖整个小区间。压合进度单独计时。
          </small>
          <h3>四个纸角对齐了吗</h3>
          <div className="body-line">
            最远两角间距<b>{spread.diameter.toFixed(2)} mm</b>
          </div>
          {guide && (
            <div className="square-compare">
              <button onClick={() => focusCorners(alignStart / count)}>收角前</button>
              <button onClick={() => focusCorners(lowerStart / count)}>收角后</button>
            </div>
          )}
          <div className="body-line">
            左右纸角间距<b>{spread.reach.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            上下纸角间距<b>{spread.vertical.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            两对角的中点错位<b>{spread.offset.toFixed(2)} mm</b>
          </div>
          <small>
            比较四个角在纸张中面上的六组直线距离。
            {guide && <>当前整个区间最大值不超过 {up(guided.corners[surface.index])} mm。</>}
            彩点标记显示网格的角，读数按连续曲面计算。
          </small>
          <StackSection surface={surface} path={section} phase={phase} seek={seek} />
          <h3>纸层最窄间隙</h3>
          <div className="body-line">
            压合全程
            <b>
              {gap.minimum} – {(Math.ceil(gap.separation * 1e5) / 1e5).toFixed(5)} mm
            </b>
          </div>
          <div className="body-line">
            {pinch ? '原干涉点修正后相距' : '同一对点此刻相距'}
            <b>{pair.separation.toFixed(5)} mm</b>
          </div>
          <button
            className="chart-toggle"
            aria-pressed={detail === 'minimum'}
            onClick={() => magnify('minimum')}
          >
            {detail === 'minimum'
              ? '返回整张纸'
              : guide
                ? '放大间隙 · 压合起点'
                : '放大间隙 · 第 23 与 24 帧之间'}
          </button>
          {guide && (
            <button className="chart-toggle" aria-pressed={pinch} onClick={() => magnify('pinch')}>
              {pinch ? '退出干涉点特写' : '复查收角干涉处'}
            </button>
          )}
          <p>
            {pinch ? (
              <>
                快速收角时，两处中面只有 0.06578 mm，纸层重叠。这里显示修正路径第 {pinchProbe.knot}{' '}
                帧，蓝线连接同一对材料点的反面。此处并非全程最窄处。
              </>
            ) : (
              <>最窄间隙只比较原纸上相距至少 {gap.cutoff} mm 的区域。</>
            )}
            两点在原纸上相距 {pair.rest.toFixed(2)} mm，放大时只显示各自周围 0.64 mm 的纸面。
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
