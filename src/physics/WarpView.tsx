import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react'
import { history, type Stage } from './warp.ts'
import { trials, release, necessaryDeviation } from './warpLaw.ts'
import { reform, digest, type Reform } from './reform.ts'
import { verifyHash } from './playback.ts'
import report from './feed.json' with { type: 'json' }
import { type Gauge, materialLine, middleChord, watch, markSection, envelope } from './warpProbe.ts'
import { locate } from './warpScan.ts'
import { warpMesh } from './warpMesh.ts'
import type { Seat } from './seat.ts'
import { warpScene } from './warpScene.ts'
import { station, classify } from './warpLayers.ts'
import { finish, opened } from './tuckMesh.ts'
import './body.css'
import './warp.css'

const stops = [
  [0, '平纸'],
  [24, '合中缝'],
  [48, '预折'],
  [72, '展开'],
  [96, '9 提角'],
  [120, '背面预折'],
  [144, '展开背面'],
  [168, '10 背面'],
  [192, '11 收窄'],
  [216, '12 背面'],
  [240, '15 打开'],
  [264, '16 合颈'],
  [324, '17 预折'],
  [384, '17 展开'],
  [408, '17 开缝'],
  [finish, '17 内翻'],
] as const
const stocks = ['锁定', '弹性', '易剪切', '较硬']
const pct = (x: number) => (100 * Math.max(0, x)).toFixed(1) + '%'
function Profile({ stage, active, index }: { stage: Stage; active: boolean; index: number }) {
  const { fibres, skins, dot } = useMemo(
    () => markSection(stage, active, index),
    [stage, active, index],
  )
  const pts = [...skins.flat(), ...fibres.flat(), dot]
  const x = pts.map((p) => p.x),
    y = pts.map((p) => p.y)
  const [l, r, b, t] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]
  const scale = Math.min(252 / (r - l), 110 / (t - b))
  const X = (v: number) => 140 + scale * (v - (l + r) * 0.5)
  const Y = (v: number) => 65 - scale * (v - (t + b) * 0.5)
  const path = (a: typeof pts) => a.map((p) => X(p.x) + ',' + Y(p.y)).join(' ')
  return (
    <svg viewBox="0 0 280 130" role="img" aria-label="正面旧折痕的横截面投影，细线连接厚向材料点">
      <polygon fill="#f9dec8" points={path([...skins[0], ...skins[2].slice().reverse()])} />
      {fibres.map((f, i) => (
        <polyline key={i} points={path(f)} stroke="#bf815d" strokeWidth=".9" fill="none" />
      ))}
      {skins.map((f, i) => (
        <polyline
          key={i}
          points={path(f)}
          stroke={i === 1 ? '#765340' : '#853c19'}
          strokeDasharray={i === 1 ? '4 3' : undefined}
          strokeWidth="1.4"
          fill="none"
        />
      ))}
      <circle cx={X(dot.x)} cy={Y(dot.y)} r={3.6} stroke="#172c31" strokeWidth="2.3" fill="white" />
    </svg>
  )
}
function initialFrame() {
  const value = new URLSearchParams(location.search).get('frame')
  const k = Number(value)
  return value && Number.isInteger(k) && k >= 0 && k <= finish ? k : finish
}
export async function read(name: string, hash: string) {
  const res = await fetch('./physics/' + name + '.bin')
  if (!res.ok) throw Error('missing ' + name + ' field')
  const buf = await res.arrayBuffer()
  await verifyHash(buf, hash)
  return buf
}
export async function loadReform() {
  return reform(...(await Promise.all([read('feed', report.hash), read('reform', digest)])))
}
export function WarpView({ flow }: { flow?: Reform }) {
  const compare = !!flow && new URLSearchParams(location.search).get('seat') === '1'
  const [seat, trial] = useState<Seat | undefined>(compare ? 'limited' : undefined)
  const bowed = !!seat
  const lab = useMemo(() => warpMesh(flow, bowed), [flow, bowed])
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof warpScene> | null>(null)
  const [k, set] = useState(() =>
      compare && !new URLSearchParams(location.search).has('frame') ? 264 : initialFrame(),
    ),
    [run, toggle] = useState(false)
  const [gauge, size] = useState<Gauge>(() => {
    const value = new URLSearchParams(location.search).get('length')
    return value === 'cross' || value === 'rim' ? value : value === '1' ? 1 : 5
  })
  const [mode, look] = useState(
      new URLSearchParams(location.search).get('ruler') === '1'
        ? 5
        : compare && k >= 264 && k <= 384
          ? 3
          : k === finish || k === 264
            ? 1
            : 0,
    ),
    [id, choose] = useState(2)
  const [probe, pick] = useState(compare ? 0 : 63),
    [mark, select] = useState(0)
  const stock = trials[Math.max(0, id - 1)]
  const stages = useMemo(() => history(stock, flow, seat), [stock, flow, seat])
  const active = id !== 0,
    stage = stages[k]
  const chord = useMemo(() => middleChord(stage, gauge, active), [stage, gauge, active])
  const curve = useMemo(() => materialLine(stage, gauge, active), [stage, gauge, active])
  // A short portion of the new central fold can fall between
  // neighbouring samples of the displayed 128-segment polyline.
  const dense = useMemo(
    () => (compare && !run && stage.seat ? materialLine(stage, gauge, active, 8192).peak : null),
    [compare, run, stage, gauge, active],
  )
  const peak = Math.max(curve.peak, dense ?? 0)
  const control = useMemo(
    () =>
      flow ? materialLine({ ...stage, flow: undefined, seat: undefined }, gauge, active) : null,
    [stage, gauge, active, flow],
  )
  const firstOver = useMemo(
    () => stages.findIndex((s, i) => i >= opened && middleChord(s, gauge, active).excess > 0),
    [stages, gauge, active],
  )
  const measure = (l: Gauge, t = k) => {
    toggle(false)
    set(t)
    size(l)
    look(5)
  }
  const section = k === 264 || (compare && k > 264 && k <= 384) ? 0 : k === finish ? 1 : -1
  const pre = section === 0 ? Math.min(k - 264, 384 - k) : 0
  const lines = useMemo(
    () => (section < 0 ? null : station(lab, section === 1, pre)),
    [lab, section, pre],
  )
  const rows = useMemo(() => lines && classify(lines, stage, active), [lines, stage, active])
  const line = rows?.[section === 0 ? probe : 60]
  function inspect(frame: number) {
    toggle(false)
    set(frame)
    look(3)
  }
  const data = useMemo(() => watch(stage, active), [stage, active])
  const [scan, save] = useState<{
    stage: Stage
    active: boolean
    result: ReturnType<typeof locate>
  }>()
  const sample = !run && scan?.stage === stage && scan.active === active ? scan.result : undefined
  useEffect(() => {
    if (run) return
    const timer = setTimeout(() => save({ stage, active, result: locate(stages, k, active) }), 120)
    return () => clearTimeout(timer)
  }, [run, k, active, stage, stages])
  const bend = stage.zones[5],
    arc = envelope(bend, active ? bend.u : 0)
  const stop = stops.find(([i]) => k <= i)!
  const deviation = Math.max(...data.flatMap((v) => [v.high - 1, 1 - v.low]))
  const held = stage.part !== 'first'
  function go(next: number, start = false) {
    if (
      (mode === 3 && (!(compare && next >= 264 && next <= 384) || (next === 384 && start))) ||
      mode === 4
    )
      look(0)
    set(next)
    toggle(start)
  }
  useEffect(() => {
    const v = warpScene(host.current!, lab)
    view.current = v
    return () => {
      v.dispose()
      view.current = null
    }
  }, [lab])
  useEffect(
    () =>
      view.current?.update(
        k,
        mode === 5 ? chord.ends : data.map((v) => v.mid),
        mode,
        line,
        sample?.marker,
        curve.points,
      ),
    [k, data, mode, line, sample, chord, curve],
  )
  useEffect(() => {
    if (!run) return
    if (mode === 3 && compare && k === 384) {
      toggle(false)
      return
    }
    if (k === finish) {
      toggle(false)
      return
    }
    const timer = setTimeout(() => set(k + 1), 32)
    return () => clearTimeout(timer)
  }, [run, k, mode, compare])
  return (
    <main className="body-lab warp">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a href="?mode=guide">宽折</a>
          <a href="?mode=warp" aria-current="page">
            紧折
          </a>
          <a href="?mode=register">配准</a>
        </nav>
        <a className="mode" href={'?step=' + (k <= 96 ? 9 : k <= 264 ? 16 : 17)}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            {(
              [
                [96, '9 提角'],
                [264, '16 合颈'],
                [finish, '17 内翻'],
              ] as const
            ).map(([i, v]) => (
              <button
                key={i}
                aria-pressed={k === i}
                onClick={() => {
                  go(i)
                  look(i === 96 ? 0 : 1)
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            {['全景', '近看', '侧看', ...(line ? ['剖面'] : [])].map((v, i) => (
              <button
                key={i}
                aria-pressed={i === mode}
                onClick={() => {
                  if (i === 3) toggle(false)
                  look(i)
                  view.current?.aim(i)
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>
              {k === stop[0] ? '' : '进行中 · '}
              {stop[1]} ·{' '}
              {mode === 5
                ? '白点在纸张中面 · 紫色为直线，橙色沿纸面'
                : mode === 3
                  ? '紫线穿过的截面 · 仅显示两面轮廓'
                  : '拖动旋转，滚轮缩放 · 白点为材料标记'}
            </small>
            <div>
              <button
                aria-label={run ? '暂停' : '播放'}
                onClick={() => {
                  if (k === finish) look(0)
                  go(k === finish ? 0 : k, !run)
                }}
              >
                {run ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button disabled={!k} aria-label="上一帧" onClick={() => go(k - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                aria-label="纸角折叠进度"
                min={0}
                max={finish}
                type="range"
                value={k}
                onChange={(e) => go(+e.target.value)}
              />
              <button disabled={k === finish} aria-label="下一帧" onClick={() => go(k + 1)}>
                <ChevronRight size={16} />
              </button>
              {k} / {finish}
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>
            {compare ? '合颈与预折' : flow ? '内翻时的纸长' : '纸内剪切'}{' '}
            <span>72 μm · 颈部裁片</span>
          </h2>
          {flow && (
            <a className="seat-link" href="?mode=warp&slip=1">
              比较内翻时各层的滑动 →
            </a>
          )}
          {compare ? (
            <>
              <div className="cut-times seat-type">
                {([undefined, 'bow', 'limited', 'full'] as const).map((name, i) => (
                  <button
                    key={i}
                    aria-pressed={seat === name}
                    onClick={() => {
                      trial(name)
                      inspect(section === 0 ? k : 264)
                    }}
                  >
                    {['原中缝', '反弧', '限形变', '全对齐'][i]}
                  </button>
                ))}
              </div>
              <p className="seat-status">
                {seat === 'limited'
                  ? '反弧上调整纸面位置，新增伸缩控制在 2% 内。旧折痕仍过度变形。'
                  : seat === 'full'
                    ? '对照反例。全对齐会拉长纸面，超过 2% 试算线。'
                    : seat === 'bow'
                      ? '中缝先反弯再合拢。只改弧形，保留原有走纸。'
                      : '圆弧中缝。沿同一条折喙线检查纸层。'}
              </p>
              <div className="seat-go">
                {(
                  [
                    [264, '合颈'],
                    [294, '预折一半'],
                    [324, '预折到底'],
                    [384, '展开'],
                  ] as const
                ).map(([frame, title]) => (
                  <button key={frame} aria-pressed={k === frame} onClick={() => inspect(frame)}>
                    {title}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {' '}
              <p>
                {flow
                  ? '预折时允许纸面移动，内翻时减小抬升。七道旧折痕仍有过度变形。'
                  : '同一片纸从平展到内翻。比较旧折痕内的错动，观察材料线怎样倾斜。'}
              </p>
              {flow && (
                <a className="seat-link" href="?mode=warp&flow=1&seat=1">
                  检查合颈时的八层纸 →
                </a>
              )}
            </>
          )}
          {line && rows ? (
            <section className="warp-layers">
              <h3>
                {section ? '内翻后 · 16 层' : '预折截面 · 目标 8 层'}
                <span>
                  {rows.filter((x) => x.match).length} / {rows.length} 条符合
                </span>
              </h3>
              {!section && compare && (
                <>
                  <div
                    className="seat-track"
                    role="img"
                    aria-label="绿色为分区吻合，橙色为分区偏移，灰色为缺层，紫线为选中位置"
                  >
                    {rows.map((r, i) => (
                      <i
                        key={i}
                        className={r.match ? 'ok' : r.required == null ? 'missing' : 'off'}
                      />
                    ))}
                    <b style={{ left: ((probe + 0.5) * 100) / 101 + '%' }} />
                  </div>
                  <small>绿 · 吻合　橙 · 偏移　灰 · 缺层　紫 · 测线</small>
                </>
              )}
              <div className="warp-strip">
                {[...line.order].map((s, i) => (
                  <b
                    key={i}
                    className={
                      section
                        ? i >= 4 && i < 12
                          ? 'tip'
                          : ''
                        : line.order.length === 8 && '41236785'[i] !== s
                          ? 'off'
                          : ''
                    }
                  >
                    {s}
                  </b>
                ))}
              </div>
              {section ? (
                <p>紫线穿过颈部、八层喙尖和另一侧颈部。数字代表原纸分区。</p>
              ) : (
                <label>
                  沿折喙线 H = {(0.1 + probe * 0.03).toFixed(2)} mm ·{' '}
                  {line.match
                    ? '分区吻合'
                    : line.order.includes('?')
                      ? '两面分区不同'
                      : !line.valid
                        ? '截面未决'
                        : line.order.length === 8
                          ? '分区偏移'
                          : '仅穿过 ' + line.order.length + ' 层'}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={probe}
                    aria-label="沿折喙线检查分区"
                    onChange={(e) => pick(+e.target.value)}
                  />
                </label>
              )}
              {compare && !section && (
                <>
                  <p>
                    目标 4 1 2 3 6 7 8 5 · 读到八层 {rows.filter((v) => v.required !== null).length}{' '}
                    / 101
                  </p>
                  {line.required !== null && line.required > 0.00001 && (
                    <p className="seat-limit">
                      固定中缝形状，保持中线和纸边，要对齐此处，新增面内伸缩偏差至少为{' '}
                      <strong>{(line.required * 100).toFixed(2)}%</strong>。
                    </p>
                  )}
                  <div className="seat-go">
                    <button onClick={() => pick(0)}>靠中缝</button>
                    <button onClick={() => pick(50)}>正中</button>
                    <button onClick={() => pick(100)}>靠纸边</button>
                  </div>
                </>
              )}
            </section>
          ) : (
            <p className="warp-context">
              {k === 96
                ? '第 9 步局部检查窗内，第 8 分区从外侧进入，层序 4、5、8。'
                : '切到「16 合颈」或「17 内翻」查看原纸分区。'}
            </p>
          )}
          <div className="cut-times">
            {stocks.map((name, i) => (
              <button
                key={name}
                aria-pressed={id === i}
                onClick={() => {
                  choose(i)
                  if (mode === 4) look(1)
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <small>
            {active
              ? '试算 G/E = ' + stock.ratio + '，阻力系数 ' + stock.yieldWork + ' mm'
              : '厚度方向禁止额外错动'}{' '}
            · 未标定
          </small>
          {compare && (
            <small className="seat-warning">
              剪切沿用圆弧试算。2% 仅约束新增走纸，不能判定真纸可折。
            </small>
          )}
          <div className="warp-measures">
            <span>
              两点表面压缩<b>{pct(1 - Math.min(...data.map((v) => v.lo)))}</b>
            </span>
            <span>
              表面拉伸<b>{pct(Math.max(...data.map((v) => v.hi)) - 1)}</b>
            </span>
            <span>
              两点三维偏差<b className={deviation > 0.02 ? 'body-risk' : ''}>{pct(deviation)}</b>
            </span>
          </div>
          <div className="warp-scan">
            <span>七道折痕采样 · 三维偏差</span>
            {sample ? (
              <b>{pct(sample.deviation)}</b>
            ) : (
              <small>{run ? '暂停后扫描' : '计算中…'}</small>
            )}
            {sample?.marker && (
              <button aria-pressed={mode === 4} onClick={() => look(mode === 4 ? 0 : 4)}>
                定位红点
              </button>
            )}
          </div>
          <section className="warp-chord">
            <div>
              <b>中面材料线</b>
              <small>2% 试算上限 {chord.limit.toFixed(2)} mm</small>
            </div>
            <div>
              {([5, 1, 'rim', 'cross'] as const).map((l) => (
                <button key={l} aria-pressed={mode === 5 && gauge === l} onClick={() => measure(l)}>
                  {l === 'cross' ? '复查 1 mm' : l === 'rim' ? '外侧 1 mm' : l + ' mm'}
                </button>
              ))}
            </div>
            <div>
              <span>两端直线</span>
              <strong className={chord.excess ? 'body-risk' : ''}>
                {chord.distance.toFixed(4)} mm
              </strong>
            </div>
            <div>
              <span>沿纸面 · 128 段</span>
              <strong className={curve.total > chord.limit ? 'body-risk' : ''}>
                {curve.total.toFixed(4)} mm
              </strong>
            </div>
            {control && (
              <div>
                <span>原路径沿纸面</span>
                <b>{control.total.toFixed(4)} mm</b>
              </div>
            )}
            <div>
              <span>分段最大伸长{dense !== null ? ' · 加查 8192 段' : ''}</span>
              <b className={peak > 1.02 ? 'body-risk' : ''}>
                {(Math.max(0, peak - 1) * 100).toFixed(2)}%
              </b>
            </div>
            {chord.excess > 0 ? (
              <p>
                纸沿曲线只会更长。要守住 2% 试算线，两端合计至少要移动{' '}
                {(1000 * chord.excess).toFixed(1)} μm。
              </p>
            ) : (
              <p>
                {peak > 1.02
                  ? '两端距离未超限，但沿纸面至少有一段拉伸超过 2%。'
                  : gauge !== 'cross' && flow && k === finish
                    ? '这段折线未检出超限。选「复查 1 mm」查看另一处拉伸。'
                    : '折线长度是实际线长的下界，不能排除局部拉伸。'}
              </p>
            )}
            <div>
              <button onClick={() => measure(gauge, 324)}>预折</button>
              <button onClick={() => measure(gauge, opened)}>开缝</button>
              {firstOver >= 0 && (
                <button onClick={() => measure(gauge, firstOver)}>内翻点距超限起点</button>
              )}
              <button onClick={() => measure(gauge, finish)}>内翻终点</button>
            </div>
            <a
              className="flow-switch"
              href={'?mode=warp&ruler=1&frame=' + k + '&length=' + gauge + (flow ? '' : '&flow=1')}
            >
              {flow ? '对照原路径' : '试用新路径'} →
            </a>
          </section>
          <div className="warp-choice">
            <strong>正面折痕截面</strong>
            {['内侧点', '外侧点'].map((s, i) => (
              <button key={s} aria-pressed={mark === i} onClick={() => select(i)}>
                {s}
              </button>
            ))}
          </div>
          <Profile stage={stage} active={active} index={mark} />
          <small>
            虚线为中面，细线沿厚度。
            {held
              ? '叠加折喙时固定旧折痕错动量。'
              : '原折痕直段全厚三维峰值 ' + pct(Math.max(arc.high - 1, 1 - arc.low)) + '。'}
          </small>
          <div className="body-note">
            <b>整张纸尚未通过验证</b>
            <p>
              裁片连续碰撞检查未检出穿透。第 9
              步保持厚度、沿轴无流动的圆弧直段，即使允许横向剪切，三维主伸长比偏差也至少有{' '}
              {pct(necessaryDeviation(stages[96].zones[5]))}。2% 是试算线。
            </p>
          </div>
          <details>
            <summary>卸载与验证范围</summary>
            <p>
              按当前参数单独松开旧折痕，直段试算剩余弯角{' '}
              {active ? Math.abs((release(bend, stock).angle * 180) / Math.PI).toFixed(1) : '0.0'}
              °。没有用它驱动动画。中面点距另取一对标记，紫线穿透显示。裁片缺尖端 3 mm
              及身体、翼和尾部。
            </p>
          </details>
          <h3>跳到动作</h3>
          <div className="warp-steps">
            {stops.map(([i, name]) => (
              <button key={i} aria-pressed={k === i} onClick={() => go(i)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  )
}
