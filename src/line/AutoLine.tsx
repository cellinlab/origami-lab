import { startOutput, endOutput, delivered, outputFrame, withOutput } from './output.ts'
import { OutputPanel } from './OutputPanel.tsx'
import { headYaw, dockDraw, drawEnd, sideSwitch, sideEnd } from './draw.ts'
import { feedEnd, feedFrame, withFeeder, type Pick } from './feeder.ts'
import { FeedPanel } from './FeedPanel.tsx'
import { boot, contactRing, squeezeRange } from './sideSeal.ts'
import seal from './sideSeal.json' with { type: 'json' }
import { formAt, open } from './preform.ts'
import {
  nipAt,
  rollAt,
  dock,
  touch,
  pressed,
  clear,
  punch,
  probeAt,
  peak,
  released,
} from './nip.ts'
import { inspect, screenMM, strokes } from './closing.ts'
import { inspectedFrame, branch, inspectionCourse, prime } from './inspection.ts'
import { useMemo, useState, useEffect, useRef } from 'react'
import { ArrowDownToLine, Pause, Play, RotateCcw } from 'lucide-react'
import { type GatherSpline } from './gather.ts'
import { type FormSheet } from './preformSheet.ts'
import { drawLine, type View } from './scene.ts'
import { path, formStart, type Stop } from './cycle.ts'
import {
  landedAt,
  heldAt,
  liftAt,
  turnedAt,
  backHold,
  crestAt,
  edgeClear,
  reseatAt,
  withdrawAt,
  arriveAt,
  takeStart,
  takeEnd,
} from './preform.ts'
import {
  advanceRun,
  toStation,
  initial,
  atLip,
  setLipTravel,
  virtualInput,
  stock,
  currentRequest,
  logCSV,
} from './controller.ts'
import './auto.css'

function follow(q: Stop): View {
  if (q.release !== undefined && q.release < delivered) return 'output'
  if (q.drawStroke !== undefined) return 'draw'
  if (q.feed) return 'feed'
  if (q.form !== undefined && q.form >= takeStart && q.form <= takeEnd + 1) return 'take'
  if (q.form !== undefined && q.form > crestAt && q.form < edgeClear) return 'edge'
  if (q.form !== undefined)
    return (q.form >= landedAt && q.form <= reseatAt) || (q.form >= liftAt && q.form < heldAt)
      ? 'profile'
      : 'form'
  if (q.gather !== undefined) return 'gather'
  if (q.leaf !== undefined) return 'leaf'
  if (q.op === 1) return 'press'
  return q.paper ? 'work' : 'all'
}
const route = [
  [-feedEnd, 'A', '纸仓取纸与单张检测'],
  [0, 'A', '方纸定位与压痕'],
  [path.findIndex((q) => q.leaf === 0), 'A', '双向折边与收角'],
  [formStart, 'B', '侧折与顶折'],
  [formStart + liftAt, 'B', '提层与托杆接力'],
  [formStart + turnedAt - 1, 'B', '翻面与背面试提'],
  [formStart + backHold, 'B', '托杆推起与回落检查'],
  [formStart + crestAt + 1, 'B', '背面双侧收边与复位'],
  [formStart + withdrawAt, 'B', '托盘接叉与带纸移载'],
  [formStart + arriveAt, 'C', '前座上方探位'],
  [formStart + takeStart, 'C', '四点夹持与取件'],
  [startOutput, 'C', '四点承接与自动下料'],
  [endOutput, 'C', '空叉返回与复位'],
  [path.findIndex((q) => q.op === 3) + delivered, 'B', '吸头与导指空跑'],
  [path.findIndex((q) => q.op === 5) + delivered, 'C', '颈喙空跑与回盘'],
] as const
const acceptance = [
  ...route.filter(([i]) => i < branch),
  [branch, 'B', '第 9 步 · 收边验收'],
] as const
const loadTrace = Array.from({ length: pressed - touch + 1 }, (_, i) => rollAt(touch + i))
const curves = (['upperForce', 'lowerForce'] as const).map((key) =>
  loadTrace.map((r) => [r.feed * 10, 36 - 32 * r[key]].join(',')).join(' '),
)

function RollingChart({ sample }: { sample: ReturnType<typeof rollAt> }) {
  return (
    <svg
      className="rolling-chart"
      viewBox="-2 0 264 40"
      role="img"
      aria-label="滚压全程增力曲线，绿线上轮，橙线下轮"
    >
      <path d="M0 4H260 M0 20H260 M0 36H260" fill="none" stroke="#c4d9d3" strokeDasharray="3 3" />
      {curves.map((points, i) => (
        <polyline
          key={i}
          points={points}
          fill="none"
          stroke={i ? '#b56521' : '#167366'}
          strokeWidth={2}
        />
      ))}
      <line x1={sample.feed * 10} x2={sample.feed * 10} y1={0} y2={40} stroke="#163d37" />
      <circle cx={sample.feed * 10} cy={36 - 32 * sample.upperForce} r={2.5} fill="#163d37" />
    </svg>
  )
}

export function AutoLine({
  spline,
  sheet,
  quality = false,
}: {
  spline: GatherSpline
  sheet: FormSheet
  quality?: boolean
}) {
  const kind = new URLSearchParams(location.search).get('draw')
  const stagger = quality && kind === '2'
  const draw = stagger ? 'alternate' : quality && kind === '1'
  const [pick, choose] = useState<Pick>(() =>
    new URLSearchParams(location.search).get('double') === '1' ? 2 : 1,
  )
  const outputStart = !quality && new URLSearchParams(location.search).get('output') === '1'
  const [mu, setMu] = useState(0.15)
  const [limit, setLimit] = useState(3)
  const [travel, setTravel] = useState(boot.travel)
  const course = useMemo(
    () =>
      withFeeder(
        setLipTravel(quality ? inspectionCourse(sheet, limit, draw) : withOutput(mu), travel),
        pick,
      ),
    [sheet, quality, limit, travel, pick, draw, mu],
  )
  const requests = course.gates
  const last = requests.at(-1)!.at
  const stages = quality ? acceptance : route
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof drawLine> | null>(null)
  const [state, set] = useState(() =>
    outputStart
      ? toStation(course, startOutput + feedEnd)
      : draw
        ? prime(course, '', stagger ? 'alternate' : 'draw')
        : quality && new URLSearchParams(location.search).has('load')
          ? prime(course, '', 'loaded')
          : quality && new URLSearchParams(location.search).get('roll') === '1'
            ? prime(course, '', 'roll')
            : quality && new URLSearchParams(location.search).get('probe') === '1'
              ? prime(course, '', 'peak')
              : quality && new URLSearchParams(location.search).get('press') === '1'
                ? prime(course, '', 'clamped')
                : new URLSearchParams(location.search).has('seal')
                  ? atLip(course)
                  : initial(),
  )
  const [playing, play] = useState(() => new URLSearchParams(location.search).get('run') === '1')
  const [speed, rate] = useState(
    outputStart || stagger ? 2 : draw || new URLSearchParams(location.search).has('roll') ? 4 : 8,
  )
  const [fault, inject] = useState('')
  const [camera, select] = useState<'all' | 'top' | 'auto'>('auto')
  const [closeUp, zoomLip] = useState(new URLSearchParams(location.search).has('seal'))
  const position = state.pos - feedEnd
  const q =
      position <= 0
        ? feedFrame(state.pos, pick)
        : quality
          ? inspectedFrame(position, draw)
          : outputFrame(position),
    done = state.phase === 'done',
    alarm = state.phase === 'tripped'
  const gate = currentRequest(state, course)
  const tools =
    q.pressStroke !== undefined && q.pressStroke >= dock ? nipAt(q.pressStroke) : undefined
  const failureEntry = alarm ? state.log.at(-1) : undefined
  const double = !!failureEntry?.caliper && failureEntry.result === 'reject'
  const failedShape = failureEntry?.id === 'B09-Q'
  const shortLip = failureEntry?.lip && failureEntry.result === 'reject'
  const showLip = q.form !== undefined && q.form >= 5 && q.form <= open + 7
  const lip = showLip ? formAt(q.form!) : undefined
  const compression = lip
    ? squeezeRange(
        contactRing(
          'right',
          sheet.skin(Math.floor(lip.k)),
          sheet.skin(Math.ceil(lip.k)),
          lip.k % 1,
        ),
        lip.sz,
      )
    : undefined
  const rollReject = failureEntry?.result === 'reject' && failureEntry.rollingLimit
  const limited = !failedShape && failureEntry?.result === 'reject'
  const reason = failureEntry?.fault ?? gate?.fault
  const alternating = stagger && q.drawStroke !== undefined && q.drawStroke >= drawEnd
  const spin = alternating ? headYaw(sheet, q.drawStroke!) : undefined
  const reading = q.closing === undefined ? undefined : inspect(sheet, q.closing)
  const material = quality
    ? 'sheet'
    : stock(position, state.phase === 'waiting' || alarm || !Number.isInteger(state.pos))
  const loaded = material === 'sheet'
  const releasing = q.release !== undefined && position <= endOutput
  const [trackWheel, followWheel] = useState(true)
  const rolling =
    tools && q.pressStroke! >= touch && q.pressStroke! <= pressed
      ? rollAt(q.pressStroke!)
      : undefined
  const focus =
    camera === 'auto'
      ? state.pos === 0 || done
        ? 'all'
        : closeUp && showLip
          ? 'seal'
          : trackWheel && rolling
            ? 'nip'
            : follow(q)
      : camera
  const active = stages.findLastIndex(([start]) => position >= start)
  const sample = state.log.filter((e) => e.result === 'ack').length
  const stage = done
    ? quality
      ? '验收结束'
      : '试件已送出 · 空盘归位'
    : q.drawStroke !== undefined
      ? alternating
        ? '第 9 步 · 分侧收折'
        : '第 9 步 · 双侧牵引'
      : q.feed
        ? stages[0][2]
        : stages[active][2]
  const status = alarm
    ? '联锁停机'
    : done
      ? '试运行结束'
      : !playing
        ? state.pos === 0
          ? '准备就绪'
          : '已暂停'
        : state.phase === 'waiting'
          ? '等待反馈'
          : '自动运行'
  useEffect(() => {
    const line = drawLine(canvas.current!, path[0], undefined, spline, sheet, pick)
    renderer.current = line
    return () => line.dispose()
  }, [spline, sheet, pick])
  useEffect(() => {
    const failure = alarm ? failureEntry?.fault : undefined
    renderer.current?.update(
      q,
      loaded,
      failure === '下吸座失压' || failure === '底层失压',
      failure === '一侧未吸住',
      failure,
      true,
    )
  }, [state.pos, alarm, loaded, pick])
  useEffect(() => renderer.current?.view(focus), [focus])
  useEffect(() => {
    if (!playing || done || alarm) return
    let lastTime = performance.now(),
      id = 0
    const read = virtualInput(fault, course)
    const tick = (now: number) => {
      const delta = Math.max(0, Math.min(100, now - lastTime)) * speed
      lastTime = now
      set((prev) => advanceRun(prev, delta, read, course))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, done, alarm, speed, fault, course])
  function reset() {
    play(false)
    set(initial())
    select('auto')
    inject('')
    zoomLip(false)
    followWheel(true)
  }
  const pose = q.pressStroke ?? 0
  const probing = quality && pose >= pressed && pose <= released
  const sensor = probeAt(pose)
  const resting = useMemo(() => (quality ? inspect(sheet, strokes) : null), [sheet, quality])
  const baseline = resting?.gap ?? 0
  const maximum = useMemo(
    () => (quality ? inspect(sheet, strokes + peak - pressed).gap! : 0),
    [sheet, quality],
  )
  const pressLabel = probing
    ? pose <= peak
      ? '上叉试压'
      : '回到预压'
    : pose === clear || pose === dock
      ? '压叉停放'
      : pose >= touch && pose <= pressed
        ? '双面滚压'
        : pose > pressed
          ? '卸载退叉'
          : '压叉进场'
  const msg = alarm
    ? reason
    : done
      ? quality
        ? '保持夹持 · 等待下一工序验证'
        : '试件已下料 · 空托盘归位'
      : state.phase === 'waiting'
        ? gate.signal
        : q.action
  return (
    <main className="line-page auto">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <span>{quality ? '收边验收' : '整线试运行'}</span>
        <a href={quality ? '?mode=line&auto=1' : '?mode=line&inspect=1'}>
          {quality ? '整线试运行' : '第 9 步验收'}
        </a>
        {draw !== true && <a href="?mode=line&inspect=1&draw=1&run=1">双侧牵引</a>}
        {!stagger && <a href="?mode=line&inspect=1&draw=2&run=1">分侧收折</a>}
        <a href="?mode=line">分站调试</a>
        <a href="./">返回教程</a>
      </header>
      <div className="line-layout">
        <section className="line-canvas">
          <canvas ref={canvas} aria-label="折鹤线自动试运行，拖动旋转，滚轮缩放" />
          <div className="line-top">
            <div className="line-views">
              {(
                [
                  ['auto', '跟随工序'],
                  ['all', '整线'],
                  ['top', '俯视'],
                ] as const
              ).map(([key, title]) => (
                <button key={key} aria-pressed={camera === key} onClick={() => select(key)}>
                  {title}
                </button>
              ))}
            </div>
            <span className="stock" data-empty={!loaded}>
              {q.feed
                ? double
                  ? '双张 · 禁止横移'
                  : q.feed.arm.tray
                    ? '托盘接纸'
                    : q.feed.arm.cup
                      ? '吸盘取纸'
                      : '空盘待料'
                : q.release !== undefined && material !== 'unknown'
                  ? q.release <= 5
                    ? '夹指保持'
                    : q.release < 9
                      ? '接料盘承载'
                      : '试件已送出'
                  : loaded
                    ? focus === 'profile'
                      ? '带纸 · 半剖'
                      : focus === 'draw' && camera === 'auto'
                        ? '吸头特写 · 剖视'
                        : '带纸试折'
                    : material === 'unknown'
                      ? '取件待确认'
                      : material === 'gripped'
                        ? '夹指带纸'
                        : '空盘 · 试件待检'}
            </span>
          </div>
          <div className="line-bottom">
            <div className="line-status">
              <b>{msg}</b>
              <span>
                {Math.floor(state.pos)} / {last}
              </span>
            </div>
            <progress value={state.pos} max={last} aria-label="已走动作段" />
            <div className="line-controls">
              <button className="line-play" disabled={done || alarm} onClick={() => play(!playing)}>
                {playing && !done && !alarm ? <Pause /> : <Play />}
                {alarm
                  ? '已锁定'
                  : done
                    ? '已结束'
                    : playing
                      ? '暂停'
                      : state.pos
                        ? '继续'
                        : '启动整线'}
              </button>
              <button title="复位演练" aria-label="复位演练" onClick={reset}>
                <RotateCcw />
              </button>
              <label>
                预览速度{' '}
                <select value={speed} onChange={(e) => rate(+e.target.value)}>
                  {[1, 2, 4, 8, 16].map((n) => (
                    <option value={n} key={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </section>
        <section className="line-info">
          <div className="line-card">
            <small className={alarm ? 'attention' : ''}>{status}　/　虚拟信号 · 未连接硬件</small>
            <h2>{stage}</h2>
            <p>
              {alternating
                ? failedShape
                  ? '八处测线已复核。边距和间隙仍超限，两侧保持吸附，禁止翻面。'
                  : alarm
                    ? '两侧保持原位，等待检查。'
                    : '横梁锁定，先收右侧，再收左侧。橙色吸头进给，绿色吸头保持。拖动可从侧面观察。'
                : double
                  ? '测得 144 μm，超过单张上限 90 μm。测厚叉留在纸角，吸盘保持，禁止向压痕台送纸。'
                  : q.feed && !alarm
                    ? state.pos
                      ? '抬起纸角后先测厚，再退出测厚叉。确认托盘吸附后才松开中央吸盘。'
                      : quality
                        ? '从纸仓取一张方纸，预折后送到 B 站检查第 9 步。边距或间隙不合格时保持夹持，禁止翻面。'
                        : '从左侧纸仓取纸，送到 A 站预折。B 站试折、翻面，C 站取件并送出。折喙段空跑。'
                    : alarm && failureEntry?.support
                      ? '夹指保持闭合。承载确认或摩擦条件未通过，禁止松夹。'
                      : releasing && !alarm
                        ? '抽屉先伸入纸下。四个橙色托点承重后，夹指张开并向两侧退出，横梁升起再送出。'
                        : rollReject
                          ? '保持夹指，压叉留在停车位。预计单轮峰值 ' +
                            rollReject.peak +
                            ' mN，超过 ' +
                            rollReject.limit +
                            ' mN 上限。'
                          : shortLip
                            ? '先保持顶角和下吸座。预计软唇最多需压缩 ' +
                              seal.max.toFixed(3) +
                              ' mm，超过所选的 ' +
                              travel.toFixed(1) +
                              ' mm。侧吸头还未下降。'
                            : compression && !alarm
                              ? '右侧吸头沿纸面起伏压缩。切换特写，拖动查看软唇与纸边的接触位置。'
                              : q.drawStroke !== undefined && !alarm
                                ? '两只绿色球头贴住纸边，向中线牵引。四对夹指跟着纸面移动，转轴保持锁定。'
                                : failedShape
                                  ? q.drawStroke !== undefined
                                    ? '四处层序正确，边距和间隙仍超限。保持吸附与夹持，禁止翻面。'
                                    : '纸拱仍过高。转轴锁定，四对夹指保持，禁止翻面。'
                                  : rolling && !alarm
                                    ? '四对夹指保持，滚轮向纸拱推进。橙色轮上的浅线标示转角。'
                                    : alarm
                                      ? limited
                                        ? '夹指保持。下一档预计增加 ' +
                                          failureEntry!.probe!.next.toFixed(2) +
                                          ' mN，超过设定的 ' +
                                          limit +
                                          ' mN。'
                                        : '已锁定当前位置。复位会清空本轮记录，重新从 A 站开始。'
                                      : quality
                                        ? probing
                                          ? '下叉和夹指保持。上叉每次下压 10 μm，根据估算的载荷增量决定是否继续。'
                                          : tools && pose !== clear
                                            ? '下叉先托，上叉再压。轮面间距包含纸厚和层间空气，撤叉时夹指继续保持。'
                                            : reading
                                              ? '白点是中线，红点是两侧纸边。沿四条测线检查纸层顺序和空隙。'
                                              : '从 A 站开始，或快进至翻面前。上下压叉协同收拢，退叉后检查纸形。'
                                        : done
                                          ? '试件留在机前接料盘，夹架与空托盘已复位。松夹后按原纸形估算，未验证回弹。'
                                          : loaded
                                            ? '同一张纸从 A 站送至 B 站翻面，双吸座随托盘送往 C 站探位。取件后再空跑折喙路径。'
                                            : material === 'unknown'
                                              ? '等待取件区清空确认。'
                                              : material === 'gripped'
                                                ? '四对夹指带纸抬升 46 mm，向前移出 250 mm。'
                                                : '试件已在接料盘上。后续为空载行程。'}
            </p>
            {q.feed && (
              <FeedPanel
                feed={q.feed}
                state={state}
                playing={playing}
                pick={pick}
                choose={choose}
              />
            )}
            {!quality && (!state.pos || releasing || done) && (
              <OutputPanel
                stroke={q.release}
                mu={mu}
                change={setMu}
                locked={playing || !!state.pos}
                replay={
                  done
                    ? () => {
                        set(toStation(course, startOutput + feedEnd, fault))
                        select('auto')
                        play(true)
                      }
                    : undefined
                }
              />
            )}
            {!quality && !alarm && !done && position < startOutput && (
              <div className="jump-row" aria-label="快进至工位">
                {(
                  [
                    [formStart, 'B 站试折'],
                    [formStart + withdrawAt, '移载到 C'],
                    [formStart + takeStart, 'C 站取件'],
                    [startOutput, '看下料'],
                  ] as const
                ).map(([at, label]) => (
                  <button
                    className="jump-close"
                    key={at}
                    disabled={position >= at}
                    onClick={() => {
                      select('auto')
                      zoomLip(false)
                      set(toStation(course, at + feedEnd, fault))
                      play(true)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {!state.pos && !playing && (
              <>
                <label className="probe-limit">
                  软唇可压行程
                  <select
                    aria-label="软唇可压行程"
                    value={travel}
                    onChange={(e) => setTravel(+e.target.value)}
                  >
                    {[2, boot.travel].map((t) => (
                      <option key={t} value={t}>
                        {t.toFixed(1)} mm · 假设
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="jump-close"
                  onClick={() => {
                    select('auto')
                    zoomLip(true)
                    set(atLip(course, fault))
                  }}
                >
                  直达侧吸
                </button>
              </>
            )}
            {compression && (
              <div className="inspection">
                <section className="probe-display" aria-label="侧吸唇压缩">
                  <div>
                    右侧软唇压缩{' '}
                    <b>
                      {compression.min.toFixed(3)} – {compression.max.toFixed(3)} mm
                    </b>
                  </div>
                  <meter value={compression.max} min={0} max={travel} aria-label="软唇行程占比" />
                  <div>
                    吸头下调 <b>{boot.depth.toFixed(2)} mm</b>
                  </div>
                  <small>预折全程需 {seal.max.toFixed(3)} mm · 仅核对行程，密封待测</small>
                </section>
                <button
                  className="jump-close"
                  onClick={() => {
                    select('auto')
                    zoomLip(focus !== 'seal')
                  }}
                >
                  {focus === 'seal' ? '看两侧联动' : '看右吸头特写'}
                </button>
              </div>
            )}
            {quality && !state.pos && (
              <label className="probe-limit">
                单轮增力上限
                <select
                  aria-label="单轮增力上限"
                  disabled={playing}
                  value={limit}
                  onChange={(e) => setLimit(+e.target.value)}
                >
                  {[0.5, 1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n} mN
                    </option>
                  ))}
                </select>
              </label>
            )}
            {quality && !state.pos && (
              <div className="jump-row">
                <button
                  className="jump-close"
                  disabled={playing}
                  onClick={() => {
                    set(prime(course, fault))
                    play(false)
                  }}
                >
                  直达收边
                </button>
                <button
                  disabled={playing}
                  className="jump-close"
                  onClick={() => {
                    set(prime(course, fault, 'press'))
                    play(false)
                  }}
                >
                  直达压合
                </button>
                <button
                  disabled={playing}
                  className="jump-close"
                  onClick={() => {
                    set(prime(course, fault, 'clamped'))
                    play(false)
                  }}
                >
                  直达试压
                </button>
              </div>
            )}
            {quality && !state.pos && (
              <div className="jump-row">
                <button
                  className="jump-close"
                  disabled={playing}
                  onClick={() => {
                    set(prime(course, fault, 'roll'))
                    select('auto')
                    play(false)
                  }}
                >
                  直达滚压起点
                </button>
                <button
                  className="jump-close"
                  disabled={playing}
                  onClick={() => {
                    set(prime(course, fault, 'loaded'))
                    select('auto')
                    play(false)
                  }}
                >
                  看滚压增力
                </button>
              </div>
            )}
            {draw && (!state.pos || failedShape) && (
              <button
                className="jump-close"
                onClick={() => {
                  select('auto')
                  set(prime(course, fault, stagger ? 'alternate' : 'draw'))
                  play(true)
                }}
              >
                {stagger ? '重放分侧收折' : failedShape ? '重放双侧牵引' : '快进到纸边牵引'}
              </button>
            )}
            {quality && reading && (
              <div className="inspection">
                {alternating && q.drawStroke !== undefined ? (
                  <section className="probe-display" aria-label="分侧收折">
                    <div>
                      {q.drawStroke === sideEnd
                        ? '两侧保持'
                        : q.drawStroke < sideSwitch
                          ? '右侧进给'
                          : '左侧进给'}
                      <b>
                        {(q.drawStroke - drawEnd).toFixed(1)} / {sideEnd - drawEnd} 段
                      </b>
                    </div>
                    <meter
                      min={0}
                      max={sideEnd - drawEnd}
                      value={q.drawStroke - drawEnd}
                      aria-label="分侧收折进度"
                    />
                    <div>
                      边距 · 左 / 右
                      <b>
                        {reading.left.offset.toFixed(2)} / {reading.right.offset.toFixed(2)} mm
                      </b>
                    </div>
                    <div>
                      间隙 · 左 / 右
                      <b>
                        {reading.left.gap?.toFixed(2) ?? '—'} /{' '}
                        {reading.right.gap?.toFixed(2) ?? '—'} mm
                      </b>
                    </div>
                    <div>
                      吸杆转角 · 左 / 右
                      <b>
                        {((spin![1] * 180) / Math.PI).toFixed(1)}° /{' '}
                        {((spin![0] * 180) / Math.PI).toFixed(1)}°
                      </b>
                    </div>
                    <small>按两侧较大值验收。杆上深线标示转角，吸力与滑移待测。</small>
                  </section>
                ) : (
                  q.drawStroke !== undefined && (
                    <section className="probe-display" aria-label="双侧牵引">
                      <div>
                        向内牵引
                        <b>
                          {Math.max(0, q.drawStroke - dockDraw).toFixed(1)} / {drawEnd - dockDraw}{' '}
                          段
                        </b>
                      </div>
                      <meter
                        min={0}
                        max={drawEnd - dockDraw}
                        value={Math.max(0, q.drawStroke - dockDraw)}
                        aria-label="双侧牵引进度"
                      />
                      <div>
                        单侧纸边内移<b>{(resting!.offset - reading.offset).toFixed(2)} mm</b>
                      </div>
                      <div>
                        最大间隙总和缩小
                        <b>
                          {reading.gap === null
                            ? '未测得'
                            : (baseline - reading.gap).toFixed(3) + ' mm'}
                        </b>
                      </div>
                      <small>给定位移，吸力、滑移与松夹回弹待验证。</small>
                    </section>
                  )
                )}
                {tools && q.drawStroke === undefined && (
                  <div className="press-gap">
                    {pressLabel}
                    <b>轮面间距 {(tools.hi - tools.lo - 2 * punch.r).toFixed(2)} mm</b>
                  </div>
                )}
                {rolling && (
                  <section className="probe-display" aria-label="四轮进给">
                    <div>
                      向纸拱推进 <b>{rolling.feed.toFixed(2)} / 26 mm</b>
                    </div>
                    <meter min={0} max={26} value={rolling.feed} aria-label="滚压行程" />
                    <div>
                      上轮 / 下轮{' '}
                      <b>
                        {(rolling.upper / (2 * Math.PI)).toFixed(2)} /{' '}
                        {(rolling.lower / (2 * Math.PI)).toFixed(2)} 圈
                      </b>
                    </div>
                    <div>
                      上压 / 下托行程{' '}
                      <b>
                        {rolling.upperTravel.toFixed(1)} / {rolling.lowerTravel.toFixed(1)} μm
                      </b>
                    </div>
                    <div>
                      轮心线空气总长 <b>{rolling.air.toFixed(2)} mm</b>
                    </div>
                    <div>
                      <span>
                        <span style={{ color: '#167366' }}>上轮</span> /{' '}
                        <span style={{ color: '#9a531a' }}>下轮</span>增力
                      </span>{' '}
                      <b>
                        {rolling.upperForce.toFixed(3)} / {rolling.lowerForce.toFixed(3)} mN
                      </b>
                    </div>
                    <RollingChart sample={rolling} />
                    <div>
                      固定测线最大间隙缩小 <b>{rolling.reduction.toFixed(1)} μm</b>
                    </div>
                    <small>相对同位置的预压纸形 · 弹性增量，节点间插值</small>
                  </section>
                )}
                {rolling && (
                  <button
                    className="jump-close"
                    onClick={() => {
                      followWheel(focus !== 'nip')
                      select('auto')
                    }}
                  >
                    {focus === 'nip' ? '看压叉与夹指' : '跟随滚轮'}
                  </button>
                )}
                {probing && (
                  <section className="probe-display" aria-label="弹性试压">
                    <div>
                      上叉追加行程 <b>{sensor.um.toFixed(1)} μm</b>
                    </div>
                    <div>
                      上轮增力{' '}
                      <b>
                        {sensor.upper.toFixed(2)} / {limit} mN
                      </b>
                    </div>
                    <meter value={sensor.upper} min={0} max={limit} aria-label="上轮增力占比" />
                    <div>
                      下轮增力 <b>{sensor.lower.toFixed(2)} mN</b>
                    </div>
                    <div>
                      间隙缩小{' '}
                      <b>
                        {reading.gap === null
                          ? '未测得'
                          : ((baseline - reading.gap) * 1000).toFixed(1) + ' μm'}
                      </b>
                    </div>
                    <small>线弹性估算 · 单轮相对预压的增量</small>
                  </section>
                )}
                {quality && q.drawStroke === undefined && pose > released && (
                  <section className="probe-display">
                    <div>试压前 → 峰值 → 回程</div>
                    <b>
                      {baseline.toFixed(3)} → {maximum.toFixed(3)} →{' '}
                      {inspect(sheet, strokes).gap!.toFixed(3)} mm
                    </b>
                    <small>弹性模型回到预压位置，未计永久折痕。</small>
                  </section>
                )}
                <div>
                  侧边距中线 <b>{reading.offset.toFixed(2)} mm</b>
                </div>
                <div>
                  四层顺序正确{' '}
                  <b>
                    {
                      (alternating
                        ? [...reading.left.rows, ...reading.right.rows]
                        : reading.rows
                      ).filter((r) => r.gaps.length === 3).length
                    }{' '}
                    / {alternating ? 8 : 4} 处
                  </b>
                </div>
                <div>
                  最大间隙总和{' '}
                  <b>
                    {reading.gap === null
                      ? '纸层未齐'
                      : reading.gap.toFixed(probing ? 3 : 2) + ' mm'}
                  </b>
                </div>
                <small>试用筛查线 · 边距与间隙总和各 ≤ {screenMM} mm</small>
              </div>
            )}
            <div className={'line-gate' + (alarm ? ' tripped' : '')}>
              <b>
                {alarm
                  ? '停机 · ' + reason
                  : done
                    ? '全部虚拟确认已收到'
                    : '待确认 · ' + gate.signal}
              </b>
              <div className="receipts">
                <span>{done ? (quality ? '验收结束' : '空盘已归位') : gate.id}</span>
                <span>
                  {sample} / {requests.length} 项确认
                </span>
              </div>
            </div>
            <ol>
              {stages.map(([k, bay, name], i) => (
                <li
                  key={k}
                  data-phase={done || i < active ? 'past' : active === i ? 'current' : 'later'}
                >
                  <b>{bay}</b>
                  {name}
                  <span>{done || i < active ? '已走完' : i === active ? status : ''}</span>
                </li>
              ))}
            </ol>
            <label className="sim-fault">
              模拟信号丢失
              <select
                disabled={playing || state.pos !== 0}
                value={fault}
                onChange={(e) => inject(e.target.value)}
              >
                <option value="">全部模拟正常</option>
                {requests
                  .filter((g) => g.id !== 'B09-Q')
                  .map((g) => (
                    <option value={g.id} key={g.id}>
                      {g.id} · {g.fault}
                    </option>
                  ))}
              </select>
            </label>
            <a
              className="bench-link"
              download="line-virtual-io.csv"
              href={
                'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(logCSV(state, course))
              }
            >
              <ArrowDownToLine size={17} />
              导出本轮确认记录
            </a>
            <a className="bench-link" href="?mode=line&inspect=1&roll=1">
              看四轮滚压与横滑 ↗
            </a>
            <a className="bench-link" href="?mode=line&inspect=1&probe=1">
              看上叉试压与回弹 ↗
            </a>
            <a className="bench-link" href="?mode=line&inspect=1&press=1">
              看第 9 步压合终点 ↗
            </a>
            <a className="bench-link" href="?mode=line&take=1">
              看 C 站夹持取件 ↗
            </a>
            <a className="bench-link" href="?mode=line&edge=1">
              看托杆配合双侧收边 ↗
            </a>
            <a className="bench-link" href="?mode=line&curl=1">
              看背面推起的限位 ↗
            </a>
            <a className="bench-link" href="?mode=line&transfer=1">
              查看带纸移载与探位 ↗
            </a>
            <h3>机构与打印件</h3>
            <div className="kits">
              {(
                [
                  ['A01', 'A · 纸仓与测厚叉'],
                  ['A03', 'A · 折边'],
                  ['A04', 'A · 收角'],
                  ['B07', 'B · 预折'],
                  ['B09-draw', 'B · 双侧牵引'],
                  ['B09-alternate', 'B · 分侧收折'],
                  ['B10-installed', 'B → C · 移载'],
                  ['C13', 'C · 接料与整机'],
                  ['C17', 'C · 折喙台'],
                  ['Line-01', '初版整机'],
                ] as const
              ).map(([id, title]) => (
                <a download key={id} href={'./line/' + id + '.zip'}>
                  <ArrowDownToLine size={14} />
                  {title}
                </a>
              ))}
            </div>
            <p>
              {draw
                ? '双吸头按几何轨迹移动。达到试验停位后仍保持夹持。'
                : quality
                  ? '收边沿用原轨迹。仅末尾 40 μm 试压计算弹性响应，完全松夹后的纸形未知。'
                  : '出料按试件保持纸形估算。'}
              第 7 步纸边离中线仍有 22.18 mm。第 17 步只在独立试台上模拟颈部裁片。
            </p>
            <a href="?mode=line&relay=1">第 9 步半剖 ↗</a>　
            <a href="?mode=line&station=C">第 17 步试台 ↗</a>
          </div>
        </section>
      </div>
    </main>
  )
}
