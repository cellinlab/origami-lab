import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import {
  correlate,
  decodeCorner,
  targets,
  join,
  meshSize,
  coverage,
  heading,
  measuringLine,
  reachKnot,
  length,
  normalBudget,
  tutorialHeading,
  witness,
  type Corner,
  type Piece,
} from './corner.ts'
import { limits, measureMarks, probeMarks } from './marks.ts'
import { cornerScene, type FocusMode } from './cornerScene.ts'
import { verifyHash } from './playback.ts'
import report from './corner.json' with { type: 'json' }
import parent from './guide.json' with { type: 'json' }
import './body.css'
import './corner.css'

export async function loadCorners() {
  async function read(name: Piece) {
    const res = await fetch('./physics/' + name + '.bin')
    if (!res.ok) throw Error('missing ' + name)
    const data = await res.arrayBuffer()
    await verifyHash(data, report[name].hash)
    const field = decodeCorner(data, name)
    if (field.count !== report[name].count) throw Error('corner metadata')
    return field
  }
  const [wing, neck] = await Promise.all([read('wing'), read('neck')])
  if (
    report.parent !== parent.hash ||
    report.join !== join ||
    report.meshSize !== meshSize ||
    report.count !== correlate(wing, neck).count
  )
    throw Error('inconsistent corner report')
  return { wing, neck }
}
const marks = [
  [6, '收拢'],
  [7, '折两侧'],
  [8 + 1 / 3, '打开'],
  [9, '提角'],
  [12, '收窄'],
  [16, '立颈'],
  [16.2, '预折'],
  [16.4, '展开'],
  [17, '折喙'],
] as const
const fmt = (d: number) => d.toFixed(2)
const startWing = new URLSearchParams(location.search).get('step') === '9'
export function CornerView({ wing, neck }: { wing: Corner; neck: Corner }) {
  const path = useMemo(() => correlate(wing, neck), [wing, neck])
  const [k, setK] = useState(startWing ? wing.count : path.count)
  const [playing, play] = useState(false)
  const [trace, showTrace] = useState(true)
  const [focus, select] = useState<FocusMode>(startWing ? 'wing' : 'neck')
  const view = useRef<ReturnType<typeof cornerScene> | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const { time, wing: w, neck: n } = path.sample(k)
  const metric = focus === 'both' ? (k <= wing.count ? 'wing' : 'neck') : focus
  const state = (metric === 'wing' ? wing : neck).at(metric === 'wing' ? w : n)
  const probe = useMemo(() => targets(metric), [metric])
  const budget = normalBudget(metric)
  const selected = metric === 'wing' ? wing : neck
  const markStats = useMemo(() => probeMarks(selected.piece, selected.at(1).frame), [selected])
  const currentMarks = measureMarks(metric, state.frame)
  const errors = probe(state, time)
  const step = metric === 'wing' ? 9 : 17
  const rays = useMemo(() => coverage(step === 9 ? wing : neck, step), [step, wing, neck])
  const before = path.times.lastIndexOf(step === 9 ? 8 : 16)
  const end = step === 9 ? wing.count : path.count
  const precrease = useMemo(() => heading(neck.at(neck.times.indexOf(16.2) / neck.count)), [neck])
  const apart = wing
    .at(w)
    .frame(...witness.wing)
    .center.distanceTo(neck.at(n).frame(...witness.neck).center)
  const [u, v] = measuringLine(wing, neck, path.sample(k), reachKnot)
  const jump = (j: number, f?: FocusMode) => {
    play(false)
    setK(Math.max(0, Math.min(path.count, j)))
    if (f) select(f)
  }
  useEffect(() => {
    const scene = cornerScene(host.current!, wing, neck)
    view.current = scene
    return () => {
      view.current = null
      scene.dispose()
    }
  }, [wing, neck])
  useEffect(() => view.current?.update(k, focus, trace), [k, focus, trace])
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setK((q) => Math.min(q + 1, path.count)), 42)
    return () => clearInterval(timer)
  }, [playing, path.count])
  useEffect(() => {
    if (playing && k >= (focus === 'wing' ? wing.count : path.count)) play(false)
  }, [playing, focus, k, wing, path])
  const toggle = () => {
    if (!playing && k >= (focus === 'wing' ? wing.count : path.count))
      setK(focus === 'both' ? 0 : before)
    play(!playing)
  }
  return (
    <main className="body-lab corner">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          纸角实验
        </h1>
        <nav>
          {[9, 17].map((s) => (
            <a
              key={s}
              href={'?mode=corner&step=' + s}
              aria-current={s === step ? 'page' : undefined}
            >
              第 {s} 步
            </a>
          ))}
        </nav>
        <a className="mode" href={'?step=' + step}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            {(['wing', 'neck', 'both'] as const).map((f, i) => (
              <button key={f} aria-pressed={focus === f} onClick={() => select(f)}>
                {['翼尖', '颈尖', '一起看'][i]}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            <button onClick={() => view.current?.reset(false)}>正面</button>
            <button onClick={() => view.current?.reset(true)}>侧面</button>
            <button aria-pressed={trace} onClick={() => showTrace(!trace)}>
              教程虚线
            </button>
          </div>
          <div className="body-controls">
            <small>{time < 6 ? '收拢续段' : '教程进度 ' + fmt(time)} · 拖动旋转，滚轮缩放</small>
            <div>
              <button onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button onClick={() => jump(Math.ceil(k) - 1)} disabled={k === 0} aria-label="上一帧">
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                min={0}
                max={path.count}
                step=".1"
                value={k}
                onChange={(e) =>
                  jump(
                    +e.target.value,
                    focus === 'wing' && +e.target.value > wing.count ? 'both' : focus,
                  )
                }
                aria-label="纸角联动进度"
              />
              <button
                onClick={() => jump(Math.floor(k) + 1)}
                disabled={k === path.count}
                aria-label="下一帧"
              >
                <ChevronRight size={16} />
              </button>
              <span>
                {Math.floor(k)} / {path.count}
              </span>
            </div>
          </div>
        </div>
        <div className="body-readings" role="complementary" aria-label="两块纸角的检查结果">
          <h2>
            {step === 9 ? '提起前页' : '向内折喙'}
            <span>局部试算</span>
          </h2>
          <p>
            从第 6 步的整纸曲面取出两块边长 32.14 mm
            的纸角。橙色为翼尖，青色为颈尖。虚线标出教程中同一块纸的边界。
          </p>
          <div className="landmarks">
            {marks.map(([t, title]) => {
              const j = path.times.lastIndexOf(t)
              return (
                <button
                  key={title}
                  aria-pressed={j === k}
                  onClick={() => jump(j, t <= 9 ? 'wing' : 'neck')}
                >
                  {title}
                </button>
              )
            })}
          </div>
          <div className="corner-jumps">
            <button
              onClick={() => {
                jump(before, metric)
                play(true)
              }}
            >
              重播第 {step} 步
            </button>
            <button onClick={() => jump(end, metric)}>查看步末</button>
          </div>
          <a href={'?mode=wrap&step=' + step}>
            {step === 9 ? '对照完整横痕的局部翻转' : '对照保留七道折边的八层预折'}
          </a>
          <h3>{step === 9 ? '翼尖' : '颈尖'}与教程的偏差</h3>
          <div className="body-line">
            尖端距离<b>{fmt(errors.tip)} mm</b>
          </div>
          <div className="body-line">
            625 点平均 / 最大
            <b>
              {fmt(errors.mean)} / {fmt(errors.max)} mm
            </b>
          </div>
          {step === 17 && (
            <div className="body-line">
              中缝夹角 / 教程
              <b>
                {fmt(heading(state))}° / {fmt(tutorialHeading(time))}°
              </b>
            </div>
          )}
          <div className="body-note">
            <b>第 {step} 步末仍未合拢</b>
            <p>
              {rays.rays} 条测线中，{rays.complete} 条覆盖预期的 {rays.expected} 层。
              {step === 9
                ? '这些测线上的前后次序正确。'
                : '最多命中 ' + rays.max + ' 层，无法确认八层顺序。'}
            </p>
          </div>
          {step === 17 && (
            <p className="corner-warning">
              预折终点的中缝夹角仅 {fmt(precrease)}°，仍未压出教程中的折痕。
            </p>
          )}
          <details className="corner-bound">
            <summary>原纸上对应的点有没有叠齐？</summary>
            <p>
              从尖端量 10 mm，在 {rays.expected} 个相邻扇区中线上各取一点。当前最远两点相距{' '}
              {fmt(currentMarks.diameter)} mm。教程中这组点在本步末重合。
            </p>
            <p>
              从 6 到 14 mm 共取 {markStats.groups} 组标记。步末各组最远点距平均{' '}
              {fmt(markStats.meanDiameter)} mm。若保留原配对，按当前厚度与伸缩限制，有{' '}
              {markStats.excluded} 组无法实现纸面法向交替反向。
            </p>
            <p>
              仅看 10 mm 中线这组，若法向必须交替反向，恒厚模型至少需允许{' '}
              {fmt(limits(metric).required * 100)}% 的伸缩。它不代表实纸的断裂极限。
            </p>
          </details>
          <h3>厚度与相交检查</h3>
          <p>
            标称厚度 0.071 mm。两块纸角在 {path.count} 段运动中通过了连续碰撞与 ±2%
            伸缩检查。两块之间的纸尚未接回，实纸可折性仍待验证。
          </p>
          <div className="body-line">
            原相交点现距<b>{fmt(apart)} mm</b>
          </div>
          <div className="body-line">
            跨片点距 / 原纸
            <b>
              {fmt(u.distanceTo(v))} / {fmt(150 - 2 * length)} mm
            </b>
          </div>
          <div className="corner-jumps">
            <button onClick={() => jump(witness.k, 'both')}>原相交点</button>
            <button onClick={() => jump(reachKnot, 'both')}>原拉伸处</button>
            <button onClick={() => jump(0, 'both')}>起点</button>
          </div>
          {focus === 'both' && k === witness.k && <p>两点原先重合，黑线标出调整后的间距。</p>}
          {focus === 'both' && k === reachKnot && (
            <p>黑线连接两处裁切边角。修正前两点相距 96.75 mm，超过了原纸长度。</p>
          )}
          <details className="corner-bound">
            <summary>为什么这里不能完全折平？</summary>
            <p>
              沿相邻两片折面的中线，各在离尖端 10 mm 处做个记号。两点在原纸上相距{' '}
              {fmt(budget.distance)} mm。按当前厚度与伸缩限制，两点的纸面法向最多相差{' '}
              {fmt(budget.angle)}°。教程要求它们反向贴合，相差 180°。
            </p>
            <p>这是固定标记的法向夹角，与喙颈的投影角不同。实纸折痕可能发生压密和永久变形。</p>
          </details>
          <div className="corner-links">
            <a href="?mode=petal">整纸提角</a>
            <a href="?mode=prefold&step=6&press=1&guide=1">第 6 步整纸</a>
            <a href={'?mode=round&joint=1&step=' + step}>整纸对照实验</a>
          </div>
        </div>
      </div>
    </main>
  )
}
