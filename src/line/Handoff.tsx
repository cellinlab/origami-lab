import { Grip } from './Grip.tsx'
import { turnaround, offset } from './turnover.ts'
import {
  reversePlan,
  advance,
  stops,
  actions as sequence,
  gates as turnGates,
  supports,
  dockIndex,
  startStep,
} from './reverse.ts'
import { stroke, type ReversePath } from './reversePath.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import type { Kami } from '../physics/kami.ts'
import { drawLine, type View } from './scene.ts'
import {
  program,
  fixture,
  dock,
  actions as pickActions,
  beats as pickBeats,
  gates as pickGates,
  checkpoint,
  cursor,
  sag,
} from './handoff.ts'
import './line.css'
export { loadMotion } from './load.ts'
export function Handoff({
  sheet,
  reverse,
  closeUp = false,
}: {
  sheet: Kami
  reverse?: ReversePath
  closeUp?: boolean
}) {
  const plan = useMemo(() => program(sheet), [sheet])
  const turn = useMemo(
    () => (reverse ? reversePlan(turnaround(sheet, plan), reverse) : undefined),
    [reverse, plan, sheet],
  )
  const beats = turn ? stops : pickBeats,
    actions = turn ? sequence : pickActions
  const gates = turn ? turnGates : pickGates
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<ReturnType<typeof drawLine> | null>(null)
  const [time, set] = useState(
      turn
        ? closeUp
          ? stops[25]
          : new URLSearchParams(location.search).has('fromRod')
            ? stops[7]
            : offset + 20
        : new URLSearchParams(location.search).has('fromPre')
          ? beats[2]
          : new URLSearchParams(location.search).has('fromA')
            ? beats[0]
            : beats[4],
    ),
    [playing, run] = useState(false),
    [view, select] = useState<View>(closeUp ? 'corner' : 'work')
  const [fault, inject] = useState(-1),
    [alarm, trip] = useState(false)
  const [loadN, force] = useState(0.1)
  const deflection = sag(loadN)
  const pos = useRef(time)
  const { step, index } = turn ? turn.locate(time) : cursor(plan, time)
  const rotor = turn?.sample(index)
  const q = rotor?.drive ?? plan.at(index)
  const [title, detail] = actions[step]
  const picking = !!turn && index > dockIndex
  const { front, upper, probe } = supports(index)
  const lift =
    picking && reverse && index >= dockIndex + 3 ? q.upper.z - reverse.pose(0).upper.z : 0
  const end = beats.at(-1)!
  useEffect(() => {
    const scene = drawLine(canvas.current!, dock(plan.nodes[0]), { sheet, plan, turn })
    viewer.current = scene
    return () => scene.dispose()
  }, [plan, sheet, turn])
  useEffect(() => viewer.current?.drive(index), [index])
  useEffect(() => viewer.current?.view(view), [view])
  function jump(t: number, replay = false, fail = -1) {
    pos.current = t
    run(replay)
    set(t)
    inject(fail)
    trip(false)
  }
  useEffect(() => {
    if (!playing) return
    let last = performance.now(),
      id = 0
    function tick(now: number) {
      const dt = Math.max(0, Math.min(100, now - last)) / 1000
      const res = turn ? advance(pos.current, dt, fault) : checkpoint(pos.current, dt, fault)
      const { time: t, halt } = res
      last = now
      pos.current = t
      set(t)
      if (halt || t === end) {
        trip(halt)
        run(false)
      } else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, fault, end, turn])
  const at = beats.indexOf(time)
  const height = q.upper.z - plan.nodes[0].upper.z
  const gap = Math.hypot(q.back.y - q.ballY, q.back.z - q.ballZ) - fixture.nose
  const head = time <= beats[5]
  const load = time >= beats[4] && time <= beats[7]
  const heads = ['上吸盘', '圆头托杆', '下吸座']
  const states = [
    time < beats[1] ? '接近' : time <= beats[4] ? '吸附' : head ? '退回' : '已退清',
    time <= beats[2] ? '待命' : time < beats[4] ? '送入' : load ? '支撑' : '退出',
    '保持',
  ]
  if (turn && time >= offset) {
    heads.splice(0, 3, '四点夹指', '托杆', '接纸座')
    const i = index - turn.start
    states.splice(
      0,
      3,
      i < 2 ? '靠近' : i <= 137 ? '锁定' : i >= 139 ? '退清' : '退出',
      i <= 2 ? '支撑' : i < 5 ? '退出' : '退清',
      i <= 6 ? '下吸' : i < 136 ? '待命' : i < 137 ? '对位' : '双吸',
    )
    if (picking) {
      heads.splice(0, 3, '前吸座', '上吸头', '托杆')
      states.splice(
        0,
        3,
        front ? '吸持' : rotor!.seat === fixture.lowerSeat ? '已退清' : '常压',
        upper
          ? '吸持'
          : index >= dockIndex + 11 + stroke
            ? '释放'
            : index >= dockIndex + 4
              ? '常压'
              : '接近',
        probe ? '支撑' : index > dockIndex + 7 + stroke ? '送入' : '待命',
      )
    }
    if (alarm) states.fill('停机')
  } else if (alarm) {
    if (fault === 0) states[0] = '未吸住'
    if (fault === 1) states[2] = '跟随上移'
    if (fault === 2) states[1] = '未承载'
    if (fault === 3) states[0] = '未确认'
  }
  return (
    <main className="line-page cell-page">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <span>B 站 · {turn ? '提角与翻面' : '花瓣折'}</span>
        <a href="?mode=line">
          <ArrowLeft size={16} />
          返回整线
        </a>
      </header>
      <div className="line-layout">
        <section className="line-canvas">
          <canvas ref={canvas} aria-label="72 微米整纸与提角机构，拖动旋转，滚轮缩放" />
          <div className="line-top">
            <div className="line-views">
              {(
                [
                  ['work', '工位'],
                  ['section', '半剖'],
                  ['shoe', turn ? '后夹点' : '跟随纸角'],
                  ...(turn ? [['corner', '背面'] as const, ['top', '俯视'] as const] : []),
                  ['dock', '整机'],
                ] as const
              ).map(([v, name]) => (
                <button
                  key={v}
                  onClick={() => (view === v ? viewer.current?.view(v) : select(v))}
                  aria-pressed={v === view}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="line-bottom">
            <div className="line-status">
              <b>{alarm ? '暂停 · ' + gates[fault].fault : title}</b>
              <span>
                动作 {step + 1} / {actions.length}
              </span>
            </div>
            <div className="line-controls">
              <button aria-label="从头播放" title="从头播放" onClick={() => jump(0, true)}>
                <RotateCcw />
              </button>
              <button aria-label="上个动作" disabled={!time} onClick={() => jump(beats[step - 1])}>
                <ChevronLeft />
              </button>
              <button
                className="line-play"
                disabled={alarm}
                aria-label={playing ? '暂停' : '播放'}
                onClick={() => (playing ? run(false) : jump(time === end ? 0 : time, true, fault))}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                aria-label="下个动作"
                disabled={time === end}
                onClick={() => jump(beats[at >= 0 ? at + 1 : step])}
              >
                <ChevronRight />
              </button>
              <input
                type="range"
                aria-label={turn ? '提角与翻面进度' : '提角进度'}
                min={0}
                max={end}
                step=".01"
                value={time}
                onChange={(e) => jump(+e.target.value)}
              />
            </div>
            <p>72 μm 整纸 · 按给定纸形计算机构轨迹，未求解吸力和摩擦</p>
          </div>
        </section>
        <section className="line-info">
          <div className="line-card">
            <small>{turn ? '教程 09 → 10　/　B 站翻面架' : '教程 09　/　B09 · 第二版'}</small>
            <h2>{title}</h2>
            <strong>
              {picking
                ? '两侧夹持 · 后座保持'
                : turn
                  ? '四点夹持 · 双座接纸'
                  : '双路吸附 · 正面插入托杆'}
            </strong>
            <p>{detail}</p>
            <dl>
              {(picking
                ? ['背面试提', '前座回缩', '球心高度']
                : rotor
                  ? ['翻面角度', '转轴高度', '后夹球间距']
                  : ['提角点升高', '托杆球心 Y', '托杆球心 Z']
              ).map((name, i) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {(picking
                      ? [lift, 60.7 - rotor!.seat, q.ballZ]
                      : rotor
                        ? [
                            (rotor.angle * 180) / Math.PI,
                            rotor.height,
                            rotor.hands[0].ends[1].distanceTo(rotor.hands[1].ends[1]),
                          ]
                        : [height, q.ballY, q.ballZ])[i].toFixed(2)}{' '}
                    <small>{rotor && !picking && !i ? '°' : 'mm'}</small>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="cell-states">
              {heads.map((label, i) => (
                <div key={i}>
                  <span>{label}</span>
                  <b>{states[i]}</b>
                </div>
              ))}
            </div>
            <p className="cell-sample">
              整纸节点 {q.k.toFixed(1)}　·　
              {alarm
                ? '动作已锁定'
                : picking
                  ? '托杆换手试验 · 未做背面预折'
                  : turn && time >= offset
                    ? '四个材料点 · 整纸未压平'
                    : load
                      ? '球头跟随同一处纸背'
                      : '球面到目标点 ' + Math.max(0, gap).toFixed(2) + ' mm'}
            </p>
            {turn && (
              <button
                className="line-reverse"
                onClick={() => {
                  select('corner')
                  jump(stops[startStep], true)
                }}
              >
                <Play size={14} /> 从双座接纸播放背面试提
              </button>
            )}
            <div className={'line-gate' + (alarm ? ' tripped' : '')}>
              <b>{alarm ? '模拟停机 · ' + gates[fault].fault : '故障演练'}</b>
              <p>
                {alarm ? gates[fault].hold : '正常播放假定检测合格。选择一项，观察哪一步被拦住。'}
              </p>
              {fault < 0 ? (
                <div className="cell-faults">
                  {gates.map((g, i) => (
                    <button key={g.fault} onClick={() => jump(beats[g.at - 1], true, i)}>
                      {g.fault}
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={() => jump(time)}>结束演练</button>
              )}
            </div>
            <h3>{turn ? '提角、翻面与背面试提' : '提角与交接'}</h3>
            <div className="line-list">
              {actions.map(([name], i) => (
                <button key={name} onClick={() => jump(beats[i])} aria-pressed={step === i}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {name}
                </button>
              ))}
            </div>
            <a
              className="bench-link"
              href={turn ? '?mode=line&station=B' : '?mode=line&station=B&turn=1'}
            >
              {turn ? '单看上吸盘与托杆交接 ↗' : '继续看四点夹持与翻面 ↗'}
            </a>
            {turn ? (
              <>
                <h3>背面如何换手</h3>
                <p>
                  前座泄压后，直径 8 mm
                  的上吸头试提同一页纸，托杆从前端接住。两侧夹持不变。试提用于检查选层和可达性，尚未执行背面预折。
                </p>
                <a className="line-download" href="./line/B10-pick.zip" download>
                  <ArrowDownToLine size={18} />
                  下载接力位 STEP、行程与联锁表
                </a>
                <Grip angle={rotor!.angle} picking={picking} />
                <h3>转架与接纸座</h3>
                <p>
                  先抬高 12 mm 让下页收折，再把转轴升到台面上方 128
                  mm。保持原纸形翻面后，两处吸座接住纸。尚未验证压平、摩擦和真实吸力。
                </p>
                <a className="line-download" href="./line/B10.zip" download>
                  <ArrowDownToLine size={18} />
                  下载翻面架 STEP、STL 和行程表
                </a>
              </>
            ) : (
              <>
                <h3>托杆会弯多少</h3>
                <div className="cell-load">
                  <label>
                    假设端部向下受力 <b>{loadN.toFixed(2)} N</b>
                    <input
                      type="range"
                      aria-label="假设端部向下受力"
                      min="0"
                      max="0.5"
                      step=".01"
                      value={loadN}
                      onChange={(e) => force(+e.target.value)}
                    />
                  </label>
                  <p>
                    自重和端力下的估算挠度为{' '}
                    <b>{(deflection.gravity + deflection.tip).toFixed(3)} mm</b>。同长度全细杆为{' '}
                    {(
                      sag(loadN, fixture.length - 12).gravity + sag(loadN, fixture.length - 12).tip
                    ).toFixed(3)}{' '}
                    mm。
                  </p>
                  <small>静态悬臂梁估算，不改变动画。实际受力尚未测量。</small>
                </div>
                <h3>试台与图纸</h3>
                <p>
                  使用可拆下吸座和前置滑台。纸形从折痕展开后开始，到纸角翻向背面结束。仍需压平、实纸标定和装配复核。
                </p>
                <a className="line-download" href="./line/B09-02.zip" download>
                  <ArrowDownToLine size={18} />
                  下载试台 STEP、STL 和行程表
                </a>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
