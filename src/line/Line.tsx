import { support as holding } from './transit.ts'
import stroke from './curl.json' with { type: 'json' }
import rev from './reverse.json' with { type: 'json' }
import { probeDeflection } from './probe.ts'
import {
  insertAt,
  clampAt,
  detachAt,
  raisedAt,
  landedAt,
  backExchange,
  backInsert,
  backHold,
  crestAt,
  edgeSeal,
  edgeStop,
  edgeClear,
  followAt,
  backReturn,
  withdrawAt,
  splitAt,
  lockAt,
  takeStart,
  takeEnd,
  takeLift,
  rejoinAt,
} from './preform.ts'
import preData from './preform.json' with { type: 'json' }
import { unpackForm, type FormSheet } from './preformSheet.ts'
import { FormPanel } from './FormPanel.tsx'
import { sequence, formAt, liftAt, sideAt, exchangeAt, heldAt, sideLoad } from './preform.ts'
import {
  handover,
  receiverLoad,
  gatherAt,
  gatherTimeline,
  gatherLabels,
  decodeGather,
  type GatherSpline,
} from './gather.ts'
import { verifyHash } from '../physics/playback.ts'
import square from '../physics/square.json' with { type: 'json' }
import { useMemo, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import { holdingThreshold } from './leafLoad.ts'
import { LeafPanel } from './LeafPanel.tsx'
import { crests, leafAt, program } from './leaf.ts'
import { guides, stages, stylus, totalLength } from './score.ts'
import {
  formStart,
  formEnd,
  gatherStart,
  leafStart,
  order,
  draws,
  previewDelta,
  advance,
  d,
  frame,
  last,
  path,
  pickup,
  pickPlan,
  operations,
  stations,
} from './cycle.ts'
import { drawLine, type View } from './scene.ts'
import './line.css'
function locateStroke(i: number) {
  return draws[i] - 0.43
}
const rear = guides.findIndex((g) => g.stage === 2)
export async function loadGather() {
  const response = await fetch('./physics/square.bin')
  if (!response.ok) throw Error('A04 file')
  const bytes = await response.arrayBuffer()
  await verifyHash(bytes, square.hash)
  return decodeGather(bytes)
}
export async function compressed(name: string, hash: string) {
  const response = await fetch('./physics/' + name + '.bin')
  if (!response.ok) throw Error(name + ' file')
  const bytes = await response.arrayBuffer()
  await verifyHash(bytes, hash)
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
}
export async function loadForm() {
  const [main, back, curl] = await Promise.all([
    compressed('preform', preData.hash),
    compressed('reverse', rev.hash),
    compressed('curl', stroke.hash),
  ])
  return unpackForm(main, back, curl)
}
export function Line({ spline, sheet }: { spline: GatherSpline; sheet: FormSheet }) {
  const take = new URLSearchParams(location.search).has('take')
  const edge = new URLSearchParams(location.search).has('edge')
  const curl = new URLSearchParams(location.search).has('curl')
  const transfer = new URLSearchParams(location.search).has('transfer')
  const back = new URLSearchParams(location.search).has('back')
  const flip = new URLSearchParams(location.search).has('flip')
  const relay = new URLSearchParams(location.search).has('relay')
  const forming = new URLSearchParams(location.search).has('preform')
  const gathering = new URLSearchParams(location.search).has('collapse')
  const station = new URLSearchParams(location.search).get('station')
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof drawLine> | null>(null)
  const folding = station === 'A' && new URLSearchParams(location.search).has('fold')
  const startFold = leafStart + crests[0] - 0.61
  const [t, set] = useState(() => {
      if (take) return formStart + takeLift
      if (edge) return formStart + edgeStop
      if (curl) return formStart + crestAt
      if (transfer) return formStart + splitAt + 0.5
      if (back) return formStart + backExchange
      if (flip) return formStart + raisedAt + 0.5
      if (relay) return formStart + exchangeAt
      if (forming) return formStart + sideAt
      if (gathering) return gatherStart + 9.5
      if (folding) return startFold
      if (station === 'A') return locateStroke(rear)
      return station === 'overview-C' ? path.findIndex((p) => p.op === 6) : 0
    }),
    [playing, run] = useState(false),
    [view, select] = useState<View>(
      take
        ? 'take'
        : edge
          ? 'edge'
          : relay || back || curl
            ? 'profile'
            : forming || flip || transfer
              ? 'form'
              : gathering
                ? 'gather'
                : folding
                  ? 'leaf'
                  : station === 'A'
                    ? 'press'
                    : 'all',
    )
  const [fault, inject] = useState(-1),
    [alarm, trip] = useState(false),
    [paper, show] = useState(true)
  const [replay, restart] = useState(0)
  const q = frame(t),
    op = operations[q.op]
  const guide = Math.min(guides.length - 1, q.score?.index ?? 0)
  const stroke = guides[guide]
  const detail = q.op === 1
  const leaf = q.leaf === undefined ? null : leafAt(q.leaf)
  const g = q.gather === undefined ? null : gatherAt(q.gather, spline)
  const taking = q.form !== undefined && q.form >= takeStart && q.form <= takeEnd + 1
  const carrying = q.form !== undefined && q.form >= withdrawAt && q.form <= rejoinAt + 1
  const tucking = q.form !== undefined && q.form > crestAt && q.form < edgeClear
  const pushing = q.form !== undefined && q.form >= backHold && q.form <= followAt
  const picking = q.form !== undefined && q.form >= landedAt && q.form < withdrawAt
  const form = q.form === undefined ? null : formAt(q.form)
  const [pressure, change] = useState(1)
  const [vacuum, adjust] = useState(10)
  const limit = useMemo(() => handover(gatherAt(12, spline)).threshold, [spline])
  const seat = useMemo(() => receiverLoad(gatherAt(22, spline)), [spline])
  const [support, setSupport] = useState(8)
  const seatLow =
    ((!!form && q.form! < detachAt) || (!!g && g.t >= 22 && g.t <= 27)) && support < seat.need
  const [sidePressure, setSidePressure] = useState(12)
  const insufficient = !sideLoad(sidePressure).pass
  const sideLow = insufficient && !!form?.sides && q.form! >= 6
  const [loadN, setLoadN] = useState(0.1)
  const flex = probeDeflection(loadN)
  const overloaded = flex.total > 0.02
  const rodLow =
    overloaded &&
    !!form &&
    ((q.form! >= insertAt && q.form! <= clampAt) ||
      (q.form! >= backInsert && q.form! <= backReturn))
  const [preload, setPreload] = useState(8)
  const clamp = holding(preload)
  const loose = !!form && q.form! >= lockAt && q.form! < rejoinAt && !clamp.pass
  const low =
    loose ||
    rodLow ||
    sideLow ||
    seatLow ||
    (!!leaf?.leaves && pressure < holdingThreshold()) ||
    (!!g && g.t >= 12 && g.t <= 22 && vacuum < limit)
  const failure = form
    ? sequence.slice(Math.ceil(q.form!)).find((n) => n.gate)?.gate
    : leaf
      ? program.slice(Math.ceil(q.leaf!)).find((n) => n.gate)?.gate
      : g
        ? gatherTimeline.slice(Math.ceil(g.t)).find(([, gate]) => gate)?.[1]
        : op.risk
  useEffect(() => {
    const scene = drawLine(canvas.current!, path[pickup], undefined, spline, sheet)
    renderer.current = scene
    return () => scene.dispose()
  }, [])
  useEffect(
    () =>
      renderer.current?.update(
        q,
        paper,
        seatLow || (alarm && (!form || failure === '底层失压')),
        sideLow,
        alarm ? failure : undefined,
      ),
    [t, paper, seatLow, alarm, sideLow, failure],
  )
  useEffect(() => renderer.current?.view(view), [view])
  useEffect(() => {
    if (view === 'take' && !taking) select(form ? 'form' : 'work')
    else if (view === 'form' && taking) select('take')
    else if (view === 'edge' && (!picking || q.form! < crestAt || q.form! > edgeClear))
      select(form ? 'form' : 'work')
    else if (form && q.form! >= heldAt && !picking && view === 'profile') select('form')
    else if (form && (view === 'gather' || view === 'work')) select('form')
    else if (!form && (view === 'form' || view === 'profile')) select('work')
    else if (g && (view === 'leaf' || (view === 'work' && g.t === 0))) select('gather')
    else if (view === 'gather' && !g) select('work')
    else if (view === 'leaf' && !leaf) select('work')
    else if (view === 'work' && leaf && q.leaf === 0) select('leaf')
    else if ((view === 'shoe' && q.op !== 3) || ((view === 'press' || view === 'nib') && q.op > 1))
      select('work')
    else if (view === 'nib' && (!q.score || q.score.phase === 'done')) select('press')
  }, [q.op, view, q.score, !!form && q.form! >= heldAt, picking, tucking, taking])
  function jump(s: number) {
    run(false)
    set(s)
    trip(false)
    inject(-1)
  }
  useEffect(() => {
    if (low) {
      run(false)
      return
    }
    if (!playing) return
    let start = performance.now(),
      id = 0,
      pos = t
    function tick(now: number) {
      const res = advance(pos, previewDelta(pos, Math.max(0, Math.min(100, now - start))), fault)
      start = now
      const stop = gatherStart + 12
      const dock = gatherStart + 22
      const waitForB = (view === 'gather' || support < seat.need) && pos < dock && res.time >= dock
      const landed = view === 'gather' && pos < dock + 5 && res.time >= dock + 5
      pos =
        vacuum < limit && pos < stop && res.time >= stop
          ? stop
          : waitForB
            ? dock
            : landed
              ? dock + 5
              : res.time
      const seal = formStart + (t < formStart + 6 ? 6 : edgeSeal)
      const stopSide = insufficient && t < seal && pos >= seal
      const near = view === 'form' || view === 'profile'
      const stopForm = near && t < formStart + liftAt ? formStart + liftAt : formEnd
      const seatRod = formStart + (t < formStart + insertAt ? insertAt : backInsert)
      const stopOverload = overloaded && t < seatRod && pos >= seatRod
      if (stopOverload) pos = seatRod
      const retain =
        formStart +
        (t < formStart + backHold
          ? backHold
          : t < formStart + crestAt
            ? crestAt
            : t < formStart + edgeStop
              ? edgeStop
              : t < formStart + withdrawAt
                ? withdrawAt
                : t < formStart + takeStart
                  ? takeStart
                  : takeEnd)
      const pauseUnload = t < retain && pos >= retain
      if (pauseUnload) pos = retain
      const pauseForm = near && t < stopForm && pos >= stopForm
      if (pauseForm) pos = stopForm
      const noClamp = !clamp.pass && t < formStart + lockAt && pos >= formStart + lockAt
      if (noClamp) pos = formStart + lockAt
      if (stopSide) pos = seal
      set(pos)

      if (
        noClamp ||
        stopOverload ||
        stopSide ||
        pauseUnload ||
        pauseForm ||
        landed ||
        waitForB ||
        res.halt ||
        pos >= last
      ) {
        trip(res.halt)
        run(false)
      } else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, fault, replay, low, vacuum, support, insufficient, overloaded, clamp.pass, view])
  function toLeaf(at: number, play = false) {
    jump(leafStart + at)
    select('leaf')
    if (play) {
      restart((n) => n + 1)
      run(true)
    }
  }
  function goGather(i: number) {
    jump(gatherStart + i)
    select('gather')
  }
  function goForm(k: number, play = false) {
    jump(formStart + k)
    if (k >= takeStart && k <= takeEnd + 1) select('take')
    else if (k >= crestAt && k <= edgeClear && (k !== crestAt || play || view === 'edge'))
      select('edge')
    else if (view !== 'profile' || (k >= heldAt && (k < landedAt || k > withdrawAt))) select('form')
    if (play) {
      restart((n) => n + 1)
      run(true)
    }
  }
  function move(v: View) {
    if (v === 'form' && !form) jump(formStart + sideAt)
    if (v === 'gather' && !g) jump(gatherStart + 9.5)
    if (v === 'leaf' && !leaf) jump(startFold)
    if (v === 'press' && !detail) jump(locateStroke(rear))
    if (v === 'shoe') jump(pickup)
    if (v === view) renderer.current?.view(v)
    select(v)
  }
  function play() {
    if (playing) {
      run(false)
      return
    }
    if (t === last) set(0)
    if ((view === 'shoe' && q.op !== 3) || ((view === 'press' || view === 'nib') && q.op > 1))
      select('work')
    run(true)
  }
  return (
    <main className="line-page">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <span>迷你折鹤线</span>
        <a href="./">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="line-layout">
        <section className="line-canvas">
          <canvas ref={canvas} aria-label="三工位折鹤线，拖动旋转，滚轮缩放" />
          <div className="line-top">
            <div className="line-views">
              {(
                [
                  ['all', '整线'],
                  ['top', '俯视'],
                  ['work', '跟随托盘'],
                  ['press', '压痕'],
                  ['leaf', '折边'],
                  ['gather', '收角'],
                  ['form', '试折'],
                  ['shoe', '吸头'],
                ] as const
              ).map(([v, title]) => (
                <button key={v} onClick={() => move(v)} aria-pressed={v === view}>
                  {title}
                </button>
              ))}
            </div>
            <label>
              <input type="checkbox" checked={paper} onChange={(e) => show(e.target.checked)} />
              参考纸形
            </label>
          </div>
          <div className="line-bottom">
            <div className="line-status">
              <b>
                {loose
                  ? '暂停 · 磁靴吸持力不足'
                  : rodLow
                    ? '暂停 · 托杆挠度超出试算值'
                    : sideLow
                      ? '暂停 · 侧吸头压差不足'
                      : low
                        ? '暂停 · 请复核压差'
                        : alarm
                          ? '暂停 · ' + failure
                          : q.action}
              </b>
              <span>
                {detail && q.score && q.score.phase !== 'done'
                  ? '第 ' + (guide + 1) + ' / ' + guides.length + ' 段'
                  : leaf
                    ? '折边 ' + Math.ceil(q.leaf!) + ' / ' + (program.length - 1)
                    : g
                      ? '收角 ' + Math.ceil(g.t) + ' / ' + (gatherTimeline.length - 1)
                      : form
                        ? '第 ' +
                          form.step +
                          ' 步 · ' +
                          Math.ceil(q.form!) +
                          ' / ' +
                          (sequence.length - 1)
                        : t.toFixed(1) + ' / ' + last}
              </span>
            </div>
            <div className="line-controls">
              <button
                title="从头播放"
                aria-label="从头播放"
                onClick={() => {
                  set(0)
                  trip(false)
                  inject(-1)
                  restart((n) => n + 1)
                  select('all')
                  run(true)
                }}
              >
                <RotateCcw />
              </button>
              <button
                title="上个动作"
                aria-label="上个动作"
                disabled={!t}
                onClick={() => jump(Math.ceil(t) - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                className="line-play"
                disabled={alarm || low}
                aria-label={playing ? '暂停' : '播放'}
                onClick={play}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                title="下个动作"
                aria-label="下个动作"
                disabled={t === last}
                onClick={() => jump(Math.floor(t) + 1)}
              >
                <ChevronRight />
              </button>
              <input
                type="range"
                min={0}
                max={last}
                step=".01"
                value={t}
                aria-label="空行动作"
                onChange={(e) => jump(+e.target.value)}
              />
            </div>
            <p>
              {detail
                ? (view === 'press' || view === 'nib' ? '隐藏上部支架 · ' : '') +
                  '橙色为当前笔迹，绿色为已走路径，未模拟残留压痕'
                : leaf
                  ? '72 μm 整纸 · 绿点表示保持吸附，未模拟下垂或回弹'
                  : g
                    ? g.t > 27
                      ? '试件留在前方夹架 · 空载切换'
                      : g.t > 22
                        ? 'B 站接纸 · 下吸座承载为假设，未验证剥离'
                        : '72 μm 整纸 · 绿吸头表示保持，未求解纸张受力'
                    : form
                      ? q.form === withdrawAt
                        ? '双座保持 · 继续播放看托盘接叉，带纸移至 C 站'
                        : carrying
                          ? taking
                            ? 'C12 · 同一张纸交给四对夹指，抬升后移至前方待检'
                            : q.form! < takeStart
                              ? '双座与原纸一起移动 · C 站仅探位，未内翻鹤喙'
                              : '试件留在待检位 · 前叉随托盘返回'
                          : q.form! > withdrawAt
                            ? '夹架保持试件 · 空架复位，随后切换至教程目标对照'
                            : picking
                              ? pushing
                                ? tucking
                                  ? '红点标出两条纸边的中点 · 白点是两点之间的中线位置'
                                  : '红点为纸尖，白点为目标横折痕中点 · 仅弯起末端，横折痕尚未翻起'
                                : view === 'profile'
                                  ? '整纸半剖 · 隐去近侧纸面和夹指，碰撞检查仍覆盖整纸'
                                  : '背面试提 · 保持两侧与后座，前座独立升降'
                              : q.form! >= heldAt
                                ? '72 μm 整纸 · 四对夹指跟随材料点，翻转时锁定夹距'
                                : q.form! >= liftAt && view === 'profile'
                                  ? '半剖显示 · 隐去近侧半张纸和部分机构，检查仍使用整张纸'
                                  : '72 μm 整纸 · 绿点表示接触保持，尚未完成压实'
                      : '机构空行程 · 纸形为教程参考，未计算折叠受力'}
            </p>
          </div>
        </section>
        <section className="line-info">
          <div className="line-nav">
            {stations.map((name, i) => (
              <button
                key={name}
                onClick={() => {
                  if (i === 1) return goForm(0)
                  jump(path.findIndex((v) => operations[v.op].bay === i))
                  select('work')
                }}
                aria-pressed={(carrying && q.tray > 0 ? 2 : op.bay) === i}
              >
                <b>{'ABC'[i]}</b>
                {name}
              </button>
            ))}
          </div>
          <div className="line-card">
            <a className="line-download" href="?mode=line&auto=1">
              整线自动试运行 ↗
            </a>
            <small style={{ display: 'block', marginTop: 8 }}>
              {taking
                ? 'C 站　/　第 10 步试件'
                : carrying
                  ? '跨站移载　/　第 10 步试件'
                  : 'ABC'[op.bay] + ' 站　/　教程 ' + op.steps}
            </small>
            <h2>
              {carrying
                ? taking
                  ? 'C 站 · 四点取件'
                  : 'B → C · 带纸移载'
                : picking
                  ? pushing
                    ? tucking
                      ? '第 10 步 · 双侧收边'
                      : '第 10 步 · 托杆推起'
                    : '第 10 步 · 背面试提'
                  : form && q.form! >= heldAt
                    ? '第 9–10 步 · 四点翻面'
                    : form && q.form! >= liftAt
                      ? '第 9 步 · 托杆接力'
                      : op.name}
            </h2>
            <strong>
              {taking
                ? 'C12 双轨取件架 · B11 接纸叉'
                : carrying
                  ? 'B11 分离式前叉 · C 站推杆'
                  : op.tool}
            </strong>
            <p>
              {carrying
                ? taking
                  ? '夹指接住原纸，抬高 46 mm 越过前吸座，再移至待检位。试件仍有纸拱，尚未折成纸鹤。'
                  : '托盘接住前叉，后梁脱开，两只吸座与试件同车移载。C 站推杆降到前吸座上方，检查可用空间。'
                : picking
                  ? pushing
                    ? tucking
                      ? '下层侧夹保持不动。两只小吸头提起上层纸边，沿中线方向收拢。球头跟随纸角。'
                      : '侧夹和后座固定，托杆推起背面纸角。红点追踪纸尖，白点标出尚未翻起的横折痕。'
                    : '保留左右两对夹指和后吸座。前座泄压、下降，上吸头只提一页，再让球头从下方接手。'
                  : form && q.form! >= heldAt
                    ? '托杆送到背面后，四对夹指接住纸边。抬离下吸座、收折、翻转，等前后吸座都接住再开夹。'
                    : form && q.form! >= liftAt
                      ? '下吸座固定底页。球头从开口进入，向上托住纸背，确认承载后才松开上吸头。'
                      : op.detail}
            </p>
            {form && (
              <FormPanel
                fault={alarm ? failure : undefined}
                flex={flex}
                clamp={clamp}
                setPreload={setPreload}
                setLoadN={setLoadN}
                time={q.form!}
                sheet={sheet}
                jump={goForm}
                profile={view === 'profile'}
                toggle={() => move(view === 'profile' ? (tucking ? 'edge' : 'form') : 'profile')}
                sidePressure={sidePressure}
                adjustSide={setSidePressure}
                vacuum={support}
                change={setSupport}
                limit={seat.need}
              />
            )}
            {leaf && <LeafPanel q={leaf} select={toLeaf} pressure={pressure} change={change} />}
            {g && g.t >= 22 && g.t <= 27 && (
              <button
                className="bench-link"
                disabled={low || alarm}
                onClick={() => {
                  // Complete the front gripper's retreat before handing off to B07.
                  select('work')
                  restart((n) => n + 1)
                  run(true)
                }}
              >
                接着播放侧折、顶折与试提
              </button>
            )}
            {g && (
              <>
                <div className="leaf-run">
                  <button
                    onClick={() => {
                      goGather(0)
                      restart((n) => n + 1)
                      run(true)
                    }}
                  >
                    从取纸播放
                  </button>
                  <button onClick={() => goGather(22)}>看交接位置</button>
                </div>
                <div className="leaf-holds">
                  <span data-on={g.front.hold}>前排吸附</span>
                  <span data-on={g.rear.hold}>后排吸附</span>
                  <span data-on={g.receiver.hold && !(seatLow || (alarm && g.t === 22))}>
                    下吸座
                  </span>
                </div>
                <div className="line-list">
                  {gatherLabels.map(([name, i], j) => (
                    <button
                      key={i}
                      aria-pressed={g.t >= i && g.t < (gatherLabels[j + 1]?.[1] ?? 29)}
                      onClick={() => goGather(i)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <dl>
                  {['前排 Y', '前排 Z', '翻转角'].map((label, i) => (
                    <div key={i}>
                      <dt>{label}</dt>
                      <dd>
                        {[g.front.y, g.front.z, (-g.rx * 180) / Math.PI][i].toFixed(1)}{' '}
                        <small>{i === 2 ? '°' : 'mm'}</small>
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="cell-load">
                  <label>
                    前排假设压差　<b>{vacuum.toFixed(1)} kPa</b>
                    <input
                      aria-label="前排假设压差"
                      type="range"
                      min="0"
                      max="15"
                      step="0.1"
                      value={vacuum}
                      onChange={(e) => adjust(+e.target.value)}
                    />
                  </label>
                  <strong>
                    {vacuum < limit ? '换手前停机 · 抗偏心力矩不足' : '通过自重静力初筛'}
                  </strong>
                  <p>
                    65 g/m² 纸，按有效半径 2 mm 估算，换手前检查 {limit.toFixed(2)}{' '}
                    kPa。未计漏气、折力与局部剥离。
                  </p>
                </div>
                {g.t >= 19 && g.t <= 27 && (
                  <div className="cell-load">
                    <label>
                      下吸座假设压差　<b>{support.toFixed(1)} kPa</b>
                      <input
                        aria-label="下吸座假设压差"
                        type="range"
                        min="0"
                        max="15"
                        step="0.1"
                        value={support}
                        onChange={(e) => setSupport(+e.target.value)}
                      />
                    </label>
                    <strong>
                      {support < seat.need
                        ? '下吸座压差不足'
                        : g.t === 22
                          ? '确认接纸后，播放查看前排退出'
                          : g.t === 27
                            ? '下吸座保持 · 可比对第 9 步'
                            : '下吸座自重静力初筛通过'}
                    </strong>
                  </div>
                )}
                <p>
                  {g.t >= 19 ? (
                    <span>
                      下吸座 Y = {g.receiver.y.toFixed(1)} mm。按自重估算，接手至少需{' '}
                      {seat.need.toFixed(2)} kPa，悬臂挠度约 {seat.sag.toFixed(3)}{' '}
                      mm。实际密封待测。
                    </span>
                  ) : (
                    '收角按给定轨迹演示。下吸座接触后前排才松开，收拢后纸层仍有拱高。'
                  )}
                </p>
                <a className="bench-link" href="?mode=line&station=B&fromA=1">
                  比对 B 站第 9 步入口 ↗
                </a>
                <a className="line-download" href="./line/A04.zip" download>
                  <ArrowDownToLine size={18} />
                  收角与接纸 STEP、试件 STL 与轴表
                </a>
              </>
            )}
            {detail && (
              <div className="line-scoring">
                <div className="line-list">
                  {stages.map((stage, i) => (
                    <button
                      key={stage.name}
                      aria-pressed={i === stroke.stage}
                      onClick={() => {
                        jump(locateStroke(guides.findIndex((g) => g.stage === i)))
                        select(i === 5 ? 'nib' : 'press')
                      }}
                    >
                      {stage.name}
                      <small>{stage.steps}</small>
                    </button>
                  ))}
                </div>
                <button
                  className="line-nib"
                  aria-pressed={view === 'nib'}
                  onClick={() => move(view === 'nib' ? 'press' : 'nib')}
                >
                  {view === 'nib' ? '查看整张纸' : '放大笔尖'}
                </button>
                <div className="line-stroke">
                  <button
                    aria-label="上一条压痕"
                    disabled={!guide}
                    onClick={() => jump(locateStroke(guide - 1))}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <b>
                    第 {guide + 1} 段　{stroke.length.toFixed(2)} mm
                  </b>
                  <button
                    aria-label="下一条压痕"
                    disabled={guide === guides.length - 1}
                    onClick={() => jump(locateStroke(guide + 1))}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
                <p>
                  {guides.length} 段共 {(totalLength / 1000).toFixed(2)} 米。纸厚{' '}
                  {stylus.gauge * 1000} μm，设定压入 {stylus.depth * 1000} μm。尚未标定压力与回弹。
                </p>
              </div>
            )}
            {q.op === 0 && (
              <button className="bench-link" onClick={() => move('press')}>
                A 站 · 检查平纸压痕 ↗
              </button>
            )}
            {(q.op < 2 || leaf) && (
              <button className="bench-link" onClick={() => goGather(0)}>
                A 站 · 收角与跨站送纸 ↗
              </button>
            )}
            {q.op <= 2 && (
              <button className="bench-link leaf-link" onClick={() => move('leaf')}>
                A 站 · 双向折边与转运 ↗
              </button>
            )}
            {!leaf && !g && !form && (
              <dl>
                {(detail
                  ? ['笔尖 X', '笔尖 Y', '压入深度']
                  : ['托盘 X', '工具离台', '双指中心距']
                ).map((label, i) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {(detail
                        ? [q.x, q.y, Math.max(0, stylus.gauge - q.z) * 1000]
                        : [q.tray, q.z, 2 * q.jaw])[i].toFixed(1)}{' '}
                      <small>{detail && i === 2 ? 'μm' : 'mm'}</small>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {q.op === 3 && (
              <p className="line-arc">
                试提 {d.lift} mm 时，吸头向折痕平移 {(path[pickup].y - d.pickY).toFixed(2)}{' '}
                mm，纸面倾斜 {((pickPlan.angle * 180) / Math.PI).toFixed(1)}°。
              </p>
            )}
            <div className={'line-gate' + (alarm ? ' tripped' : '')}>
              <b>
                {loose
                  ? '暂停 · 磁靴吸持力不足'
                  : rodLow
                    ? '暂停 · 托杆挠度超出试算值'
                    : low
                      ? '暂停 · 请复核压差'
                      : alarm
                        ? '模拟停机 · ' + failure
                        : '放行条件 · ' + op.gate}
              </b>
              <p>
                {alarm
                  ? '保留支撑，等待人工复核。跳转或重播将结束本次演练。'
                  : '正常演示假定检测合格。选择故障演练，查看停机位置。'}
              </p>
              <button
                disabled={low && fault < 0}
                onClick={() => {
                  if (fault >= 0) {
                    inject(-1)
                    trip(false)
                    run(false)
                    return
                  }
                  inject(q.op)
                  if (!leaf && !g && !form)
                    set(detail ? draws.at(-1)! - 1 : path.findIndex((a) => a.op === q.op))
                  run(true)
                }}
              >
                {fault >= 0 ? '清除模拟故障' : '模拟' + failure}
              </button>
              {op.link && <a href={op.link}>查看纸厚实验 ↗</a>}
            </div>
            <a className="bench-link" href="?mode=line&station=B&turn=1">
              B 站 · 提角、翻面与接纸 ↗
            </a>
            <a className="bench-link" href="?mode=line&station=B&turn=1&reverse=1">
              B 站 · 背面试提与托杆接力 ↗
            </a>
            <a className="bench-link" href="?mode=line&station=C">
              C 站 · 开缝与折喙试台 ↗
            </a>
            <h3>工序导航</h3>
            <a className="bench-link" href="?mode=line&take=1">
              C 站 · 四点取件 ↗
            </a>
            <a className="bench-link" href="?mode=line&transfer=1">
              B → C · 托盘带纸移载 ↗
            </a>
            <a className="bench-link" href="?mode=line&edge=1">
              背面双侧收边 · 看纸边间距 ↗
            </a>
            <a className="bench-link" href="?mode=line&curl=1">
              背面托杆 · 看纸尖和横折痕 ↗
            </a>
            <a className="bench-link" href="?mode=line&back=1">
              第 10 步 · 整机背面接力 ↗
            </a>
            <a className="bench-link" href="?mode=line&flip=1">
              第 10 步 · 整机带纸翻面 ↗
            </a>
            <a className="bench-link" href="?mode=line&relay=1">
              第 9 步 · 整机托杆半剖 ↗
            </a>
            <div className="line-list">
              {order.map((i) => {
                const item = operations[i]
                return (
                  <button
                    key={item.name}
                    aria-pressed={q.op === i}
                    onClick={() => {
                      if (i === 9) return goForm(0)
                      if (i === 8) return toLeaf(0)
                      if (i === 2) return goGather(0)
                      jump(
                        i === 1
                          ? draws[0] - 4
                          : path.findIndex((v) => v.op === i && (i === 3 ? v.gate : true)),
                      )
                      select(i === 1 ? 'press' : 'work')
                    }}
                  >
                    <span>
                      {'ABC'[item.bay]}
                      {i === 9 ? '07' : i === 8 ? 3 : i === 2 ? 4 : i + 1}
                    </span>
                    {item.name}
                  </button>
                )
              })}
            </div>
            <h3>结构与打印</h3>
            <p>
              主底板 {d.bed[0]} × {d.bed[1]} mm，左侧增加折边台和前侧转运轨。整线 STEP
              和试制件分开提供。
            </p>
            <a className="line-download" href="./line/A03.zip" download>
              <ArrowDownToLine size={18} />
              折边台 STEP、吸板 STL 和行程表
            </a>
            <a className="line-download" href="./line/Line-01.zip" download>
              <ArrowDownToLine size={18} />
              下载 STEP、STL 和零件表
            </a>
          </div>
        </section>
      </div>
    </main>
  )
}
