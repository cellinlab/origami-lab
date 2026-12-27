import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { loadPetal, read } from './PetalView.tsx'
import { petalScene } from './petalScene.ts'
import { decodeKami, paperMark, comparePaper, locationInSpan, kamiGauge } from './kami.ts'
import { tuckModel, tuckScene } from './tuckScene.ts'
import { oldTurn, returnOnset } from './spineProbe.ts'
import { broadSweep, edgeLimit, returnReading } from './loose.ts'
import { opened, increments } from './tuckMesh.ts'
import report from './kami.json' with { type: 'json' }
import original from './relieve.json' with { type: 'json' }
import { extendKami, columns, crossY } from './closure.ts'
import { ClosurePanel } from './ClosurePanel.tsx'
import closure from './closure.json' with { type: 'json' }
import feed from './infeed.json' with { type: 'json' }
import turn from './turn.json' with { type: 'json' }
import recover from './recover.json' with { type: 'json' }
import nest from './nest.json' with { type: 'json' }
import settle from './settle.json' with { type: 'json' }
import squeeze from './squeeze.json' with { type: 'json' }
import reach from './reach.json' with { type: 'json' }
import './kami.css'

export async function loadPaper() {
  if (report.relief !== original.relief) throw Error('different parent')
  const [parent, data] = await Promise.all([loadPetal(), read('kami', report.hash)])
  const path = decodeKami(parent, data)
  if (
    path.count !== report.count ||
    path.fork !== report.fork ||
    path.edits.join() !== report.spans.join()
  )
    throw Error('different paper path')
  if (new URLSearchParams(location.search).get('layers') === '1') {
    if (closure.parent !== report.hash) throw Error('wrong closure parent')
    if (feed.parent !== closure.hash) throw Error('wrong infeed parent')
    if (turn.parent !== feed.hash) throw Error('wrong turn parent')
    if (reach.parent !== turn.hash) throw Error('wrong reach parent')
    if (squeeze.parent !== reach.hash) throw Error('wrong squeeze parent')
    if (settle.parent !== squeeze.hash) throw Error('wrong settle parent')
    if (recover.parent !== nest.hash) throw Error('wrong recover parent')
    if (nest.parent !== settle.hash) throw Error('wrong nest parent')
    const [first, second, third, fourth, fifth, sixth, seventh, eighth] = await Promise.all([
      read('closure', closure.hash),
      read('infeed', feed.hash),
      read('turn', turn.hash),
      read('reach', reach.hash),
      read('squeeze', squeeze.hash),
      read('settle', settle.hash),
      read('nest', nest.hash),
      read('recover', recover.hash),
    ])
    const next = extendKami(path, first)
    if (next.count !== closure.count || next.count - path.count !== closure.spans)
      throw Error('wrong layer scan')
    const last = extendKami(next, second)
    if (last.count !== feed.count || last.count - next.count !== feed.spans)
      throw Error('wrong infeed path')
    const turned = extendKami(last, third)
    if (turned.count !== turn.count || turned.count - last.count !== turn.spans)
      throw Error('wrong turn path')
    const all = extendKami(turned, fourth)
    if (all.count !== reach.count || all.count - turned.count !== reach.spans)
      throw Error('wrong reach path')
    const pressed = extendKami(all, fifth)
    if (pressed.count !== squeeze.count || pressed.count - all.count !== squeeze.spans)
      throw Error('wrong squeeze path')
    const settled = extendKami(pressed, sixth)
    if (settled.count !== settle.count || settled.count - pressed.count !== settle.spans)
      throw Error('wrong settle path')
    const nested = extendKami(settled, seventh)
    if (nested.count !== nest.count || nested.count - settled.count !== nest.spans)
      throw Error('wrong nest path')
    const corrected = extendKami(nested, eighth)
    if (corrected.count !== recover.count || corrected.count - nested.count !== recover.spans)
      throw Error('wrong recover path')
    return { path: corrected, parent, extended: true }
  }
  return { path, parent, extended: false }
}
type Paper = Awaited<ReturnType<typeof loadPaper>>
type Move = (k: number, start?: boolean) => void
const spot = 221 + locationInSpan
const fmt = (v: number, digits = 4) => (v * 100).toFixed(digits) + '%'
const inks = ['#68645e', '#c83b20', '#007967']
function Compression({ paper, k, go }: { paper: Paper; k: number; go: Move }) {
  const { path, parent } = paper
  const samples = useMemo(
    () => Array.from({ length: 81 }, (_, i) => comparePaper(path, parent, 221 + i / 80)),
    [path, parent],
  )
  const here = k >= 221 && k <= 222
  const time = here ? k : spot
  const values = comparePaper(path, parent, time)
  const height = (v: number) => 120 - (v - 0.0193) * 112000
  const pos = (time - 221) * 256 + 22
  const prev = path.edits.findLast((v) => v + 0.5 < k - 1e-6)
  const next = path.edits.find((v) => v + 0.5 > k + 1e-6)
  return (
    <>
      <h2>
        纸厚多了 1 μm<span>第 9 步</span>
      </h2>
      <p>
        紫点标出纸背同一位置。第 221 段两端都合格，中间一度压得太紧。拖动小滑块，比较这里的压缩量。
      </p>
      <div className="kami-graph">
        <svg
          viewBox="0 0 300 148"
          role="img"
          aria-label="第 221 段纸背压缩率，直接加厚超过 2%，插入修正点后回到线内"
        >
          <path d="M22 41.6H278" stroke="#bd8c74" strokeDasharray="4 3" />
          <text x="22" y="34">
            试算线 2%
          </text>
          <path d={'M' + pos + ' 12V124'} stroke="#7355b2" opacity=".75" />
          {inks.map((color, j) => (
            <g key={j}>
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeDasharray={j === 0 ? '4 3' : undefined}
                points={samples.map((v, i) => [22 + 3.2 * i, height(v[j])].join(',')).join(' ')}
              />
              <circle cx={pos} cy={height(values[j])} r="3.6" fill={color} stroke="white" />
            </g>
          ))}
          <text x="22" y="141">
            221
          </text>
          <text x="150" textAnchor="middle" y="141">
            221.5
          </text>
          <text x="278" textAnchor="end" y="141">
            222
          </text>
        </svg>
        <input
          type="range"
          min="0"
          max="1000"
          value={Math.round((time - 221) * 1000)}
          aria-label="第 221 段局部进度"
          onChange={(e) => go(221 + Number(e.target.value) / 1000)}
        />
      </div>
      <div className="body-line">
        <strong>
          {here ? '当前' : '图中'}位置 {time.toFixed(4)}
        </strong>
        <button onClick={() => go(spot)}>回到超限点</button>
      </div>
      {['71 μm 原轨迹', '72 μm 直接加厚', '72 μm 修正后'].map((s, i) => (
        <div key={s} style={{ color: inks[i] }} className="body-line">
          <span>{s}</span>
          <b>{fmt(values[i])}</b>
        </div>
      ))}
      <h3>保留 480 个原姿态</h3>
      <p>
        原来的 479 段里有 {path.edits.length} 段未通过检查。每段增加一个中间姿态，控制点最多微调{' '}
        {(1000 * path.maxShift).toFixed(2)} μm。三维图始终播放修正后的 72 μm 纸。
      </p>
      <div className="corner-jumps">
        <button disabled={prev === undefined} onClick={() => prev !== undefined && go(prev + 0.5)}>
          上一处修正
        </button>
        <button disabled={next === undefined} onClick={() => next !== undefined && go(next + 0.5)}>
          下一处修正
        </button>
      </div>
      <div className="body-note">
        <b>通过 {path.count} 段碰撞和伸缩检查</b>
        <p>
          这段试折从双正方形尚未压平时开始。收拢止点的侧边仍偏离中线{' '}
          {original.residual[1].side.toFixed(2)} mm。2% 是试算值，真实纸张的压痕和受力仍待测量。
        </p>
      </div>
      <div className="corner-links">
        <a href="?mode=kami&layers=1">检查收边层序 →</a>
        <a href="?mode=petal">查看 71 μm 整纸</a>
        <a href="?mode=roll">试折回弯截面 →</a>
        <a href="?mode=kami&step=17">检查折喙 →</a>
      </div>
    </>
  )
}

function Neck({ k, model, go }: { k: number; model: ReturnType<typeof tuckModel>; go: Move }) {
  const base = oldTurn(k),
    thick = oldTurn(k, kamiGauge),
    onset = returnOnset(kamiGauge)
  const gap = Math.min(...model.layers.slice(1).map((q, i) => q.from - model.layers[i].to))
  return (
    <>
      <h2>
        旧折痕先超限<span>第 17 步</span>
      </h2>
      <p>只看打开中缝后的局部内翻。青色是颈，橙色是喙。两个白点跟随同一道旧折痕上的两处材料。</p>
      <div className="body-note">
        <b>材料检查失败</b>
        <p>
          内翻开始前，回折半径仅 0.042 mm。按 72 μm 恒厚纸计算，纸背在第 7 步第一小段的{' '}
          {fmt(onset.back, 1)} 附近越过 2% 试算线。
        </p>
      </div>
      <h3>
        同一位置的变形 · {k} / {increments}
      </h3>
      <div className="kami-values">
        <span>纸厚</span>
        <span>纸背压缩</span>
        <span>纸面伸长</span>
        {[base, thick].map((p, j) => (
          <div key={j}>
            <span>{71 + j} μm</span>
            <b>{fmt(p.compression, 2)}</b>
            <b>{fmt(p.extension, 2)}</b>
          </div>
        ))}
      </div>
      <div className="landmarks">
        {[0, 30, 60].map((v, j) => (
          <button key={v} onClick={() => go(v)} aria-pressed={k === v}>
            {['打开中缝', '内翻一半', '内翻终点'][j]}
          </button>
        ))}
      </div>
      <h3>终点层序 · 72 μm</h3>
      <div className="kami-sectors" aria-label="纸层的原始分区编号">
        {model.layers.map((p, i) => (
          <span key={i} className={p.tip ? 'is-tip' : ''}>
            {p.sector}
          </span>
        ))}
      </div>
      <p>
        数字对应原纸分区。沿终点紫线穿过 4 层颈、8 层喙和 4 层颈，最小间隙 {(1000 * gap).toFixed(2)}{' '}
        μm。
      </p>
      <p>60 段局部网格未检出碰撞。此处省去了身体和尖端 3 mm，不能接在第 9 步整纸轨迹后执行。</p>
      <h3>给旧折痕留出宽度</h3>
      <a className="body-link" href="?mode=roll">
        看回弯试验，追踪同一对白点 →
      </a>
      <p>
        另取同样厚的纸角，把中缝半径放宽到 1.83 mm，斜折半径放宽到 2.01
        mm。预折至背面提角的最大压缩上界为{' '}
        {fmt(1 - Math.min(...broadSweep(kamiGauge).map((v) => v.min)), 3)}。第 9
        步末正面纸边仍偏离中线 {Math.abs(returnReading(96).lateral).toFixed(2)} mm。
      </p>
      <p>
        按这组半圆折痕的几何限制，至少一侧会差 {edgeLimit(kamiGauge).worse.toFixed(2)}{' '}
        mm。暂不接入后续收紧动作。
      </p>
      <div className="corner-links">
        <a href="?mode=spine&wide=1">看 71 μm 宽折</a>
        <a href="?mode=kami">回看整纸提角 →</a>
      </div>
    </>
  )
}

export function KamiView({ paper }: { paper: Paper | null }) {
  const host = useRef<HTMLDivElement>(null)
  const model = useMemo(() => (paper ? null : tuckModel(true, false, kamiGauge)), [paper])
  const scan = paper?.extended
  const first = scan ? paper.parent.count : 0
  const [station, select] = useState(0)
  const [k, setK] = useState(() =>
      paper
        ? scan
          ? paper.path.labels[paper.path.count]
          : spot
        : new URLSearchParams(location.search).get('pose') === 'open'
          ? 0
          : increments,
    ),
    [playing, play] = useState(false)
  const view = useRef<ReturnType<typeof petalScene> | null>(null)
  const neck = useRef<ReturnType<typeof tuckScene> | null>(null)
  const [dir, aim] = useState(0)
  const end = paper ? paper.path.labels[paper.path.count] : increments
  const go: Move = (v, start = false) => {
    setK(v)
    play(start)
  }
  useEffect(() => {
    if (paper)
      view.current = petalScene(host.current!, paper.path, paper.extended ? undefined : paperMark)
    if (model) neck.current = tuckScene(host.current!, model)
    return () => {
      view.current?.dispose()
      neck.current?.dispose()
      view.current = null
      neck.current = null
    }
  }, [model, paper])
  useEffect(() => {
    if (paper) {
      const index = paper.path.tick(k)
      if (paper.extended) {
        const cut = columns(paper.path, index, report.count)[station]
        view.current?.column(
          -cut.x,
          crossY,
          cut.hits.map((v) => v.z),
        )
      }
      view.current?.update(index, false)
    } else neck.current?.update(opened + k, dir === 2, false, false, -1, false, dir === 1)
  }, [k, paper, dir, station])
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(
      () =>
        setK((v) => {
          if (!paper) return Math.min(end, v + 1)
          return paper.path.labels[Math.min(paper.path.count, Math.floor(paper.path.tick(v)) + 1)]
        }),
      scan ? 230 : paper ? 60 : 105,
    )
    return () => clearInterval(timer)
  }, [paper, playing, end, scan])
  useEffect(() => {
    if (k >= end) play(false)
  }, [k, end])
  function adjust(i: number) {
    aim(i)
    if (paper) view.current?.reset((['orbit', 'side', 'front'] as const)[i])
    else neck.current?.update(opened + k, i === 2, false, true, -1, false, i === 1)
  }
  const idx = paper ? paper.path.tick(k) : k
  const step = (n: number) => go(paper ? paper.path.labels[n] : n)
  return (
    <main className="body-lab corner petal kami">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          纸厚对照
        </h1>
        <nav>
          <a
            href={scan ? '?mode=kami&layers=1' : '?mode=kami'}
            aria-current={paper ? 'page' : undefined}
          >
            {scan ? '整纸收边' : '整纸提角'}
          </a>
          <a href="?mode=kami&step=17" aria-current={!paper ? 'page' : undefined}>
            折喙局部
          </a>
        </nav>
        <a href={paper ? '?step=8.67' : '?step=16.7'} className="mode">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            <button onClick={() => go(first, true)}>重播</button>
            <button onClick={() => go(end)}>看终点</button>
          </div>
          <div className="body-tool views-body">
            {['斜看', '侧看', paper ? '正面' : '近看'].map((v, i) => (
              <button key={v} onClick={() => adjust(i)}>
                {v}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>
              72 μm · {paper ? (scan ? '整纸收边' : '修正轨迹') : '材料超限 · 诊断回放'} ·
              拖动旋转，滚轮缩放
            </small>
            <div>
              <button
                aria-label={playing ? '暂停' : '播放'}
                onClick={() => go(k === end ? first : k, !playing)}
              >
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button
                aria-label="上一帧"
                disabled={k === first}
                onClick={() => step(Math.ceil(idx) - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                aria-label="试折进度"
                min={first}
                max={end}
                step={paper ? 0.001 : 1}
                value={k}
                onChange={(e) => go(+e.target.value)}
              />
              <button
                aria-label="下一帧"
                disabled={k === end}
                onClick={() => step(Math.floor(idx) + 1)}
              >
                <ChevronRight size={16} />
              </button>
              <span>
                {Number((k - first).toFixed(3))} / {end - first}
              </span>
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          {paper?.extended ? (
            <ClosurePanel path={paper.path} k={idx} station={station} select={select} go={go} />
          ) : paper ? (
            <Compression paper={paper} k={k} go={go} />
          ) : (
            <Neck k={k} model={model!} go={go} />
          )}
        </div>
      </div>
    </main>
  )
}
