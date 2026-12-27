import { useEffect, useRef, useState } from 'react'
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
export function Line() {
  const station = new URLSearchParams(location.search).get('station')
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof drawLine> | null>(null)
  const folding = station === 'A' && new URLSearchParams(location.search).has('fold')
  const startFold = leafStart + crests[0] - 0.61
  const [t, set] = useState(() => {
      if (folding) return startFold
      if (station === 'A') return locateStroke(rear)
      return station === 'overview-C' ? path.findIndex((p) => p.op === 6) : 0
    }),
    [playing, run] = useState(false),
    [view, select] = useState<View>(folding ? 'leaf' : station === 'A' ? 'press' : 'all')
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
  const [pressure, change] = useState(1)
  const low = !!leaf?.leaves && pressure < holdingThreshold()
  const failure = leaf ? program.slice(Math.ceil(q.leaf!)).find((n) => n.gate)?.gate : op.risk
  useEffect(() => {
    const scene = drawLine(canvas.current!, path[pickup])
    renderer.current = scene
    return () => scene.dispose()
  }, [])
  useEffect(() => renderer.current?.update(q, paper), [t, paper])
  useEffect(() => renderer.current?.view(view), [view])
  useEffect(() => {
    if (view === 'leaf' && !leaf) select('work')
    else if (view === 'work' && leaf && q.leaf === 0) select('leaf')
    else if ((view === 'shoe' && q.op !== 3) || ((view === 'press' || view === 'nib') && q.op > 1))
      select('work')
    else if (view === 'nib' && (!q.score || q.score.phase === 'done')) select('press')
  }, [q.op, view, q.score])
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
      pos = res.time
      set(pos)

      if (res.halt || pos >= last) {
        trip(res.halt)
        run(false)
      } else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, fault, replay, low])
  function toLeaf(at: number, play = false) {
    jump(leafStart + at)
    select('leaf')
    if (play) {
      restart((n) => n + 1)
      run(true)
    }
  }
  function move(v: View) {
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
              <b>{low ? '暂停 · 请复核压差' : alarm ? '暂停 · ' + failure : q.action}</b>
              <span>
                {detail && q.score && q.score.phase !== 'done'
                  ? '第 ' + (guide + 1) + ' / ' + guides.length + ' 段'
                  : leaf
                    ? '折边 ' + Math.ceil(q.leaf!) + ' / ' + (program.length - 1)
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
                  jump(path.findIndex((v) => operations[v.op].bay === i))
                  select('work')
                }}
                aria-pressed={op.bay === i}
              >
                <b>{'ABC'[i]}</b>
                {name}
              </button>
            ))}
          </div>
          <div className="line-card">
            <small>
              {'ABC'[op.bay]} 站　/　教程 {op.steps}
            </small>
            <h2>{op.name}</h2>
            <strong>{op.tool}</strong>
            <p>{op.detail}</p>
            {leaf && <LeafPanel q={leaf} select={toLeaf} pressure={pressure} change={change} />}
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
            {q.op <= 2 && (
              <button className="bench-link leaf-link" onClick={() => move('leaf')}>
                A 站 · 双向折边与转运 ↗
              </button>
            )}
            {!leaf && (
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
                {low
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
                  if (!leaf) set(detail ? draws.at(-1)! - 1 : path.findIndex((a) => a.op === q.op))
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
            <div className="line-list">
              {order.map((i) => {
                const item = operations[i]
                return (
                  <button
                    key={item.name}
                    aria-pressed={q.op === i}
                    onClick={() => {
                      if (i === 8) return toLeaf(0)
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
                      {i === 8 ? 3 : i === 2 ? 4 : i + 1}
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
