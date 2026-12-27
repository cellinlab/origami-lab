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
import { advance, d, frame, last, path, pickup, pickPlan, operations, stations } from './cycle.ts'
import { drawLine, type View } from './scene.ts'
import './line.css'
export function Line() {
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof drawLine> | null>(null)
  const [t, set] = useState(() => {
      const station = new URLSearchParams(location.search).get('station')
      return station === 'overview-C' ? path.findIndex((p) => p.op === 6) : 0
    }),
    [playing, run] = useState(false),
    [view, select] = useState<View>('all')
  const [fault, inject] = useState(-1),
    [alarm, trip] = useState(false),
    [paper, show] = useState(true)
  const [replay, restart] = useState(0)
  const q = frame(t),
    op = operations[q.op]
  useEffect(() => {
    const scene = drawLine(canvas.current!, path[pickup])
    renderer.current = scene
    return () => scene.dispose()
  }, [])
  useEffect(() => renderer.current?.update(q, paper), [t, paper])
  useEffect(() => renderer.current?.view(view), [view])
  useEffect(() => {
    if (view === 'shoe' && q.op !== 3) select('work')
  }, [q.op, view])
  function jump(s: number) {
    run(false)
    set(s)
    trip(false)
    inject(-1)
  }
  useEffect(() => {
    if (!playing) return
    let start = performance.now(),
      id = 0,
      pos = t
    function tick(now: number) {
      const res = advance(pos, Math.max(0, Math.min(100, now - start)) / 800, fault)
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
  }, [playing, fault, replay])
  function move(v: View) {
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
    if (view === 'shoe' && q.op !== 3) select('work')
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
                  ['shoe', '吸头特写'],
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
              <b>{alarm ? '暂停 · ' + op.risk : q.action}</b>
              <span>
                {t.toFixed(1)} / {last}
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
                disabled={alarm}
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
            <p>机构空行程 · 参考纸形来自教程，未计算工具与纸的接触</p>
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
            <dl>
              {['托盘 X', '工具离台', '双指中心距'].map((label, i) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {[q.tray, q.z, 2 * q.jaw][i].toFixed(1)} <small>mm</small>
                  </dd>
                </div>
              ))}
            </dl>
            {q.op === 3 && (
              <p className="line-arc">
                试提 {d.lift} mm 时，吸头向折痕平移 {(path[pickup].y - d.pickY).toFixed(2)}{' '}
                mm，纸面倾斜 {((pickPlan.angle * 180) / Math.PI).toFixed(1)}°。
              </p>
            )}
            <div className={'line-gate' + (alarm ? ' tripped' : '')}>
              <b>{alarm ? '模拟停机 · ' + op.risk : '放行条件 · ' + op.gate}</b>
              <p>
                {alarm
                  ? '保留支撑，等待人工复核。跳转或重播将结束本次演练。'
                  : '正常演示假定检测合格。选择故障演练，查看停机位置。'}
              </p>
              <button
                onClick={() => {
                  if (fault >= 0) {
                    inject(-1)
                    trip(false)
                    run(false)
                    return
                  }
                  inject(q.op)
                  set(path.findIndex((a) => a.op === q.op))
                  run(true)
                }}
              >
                {fault >= 0 ? '清除模拟故障' : '模拟' + op.risk}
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
              {operations.map((item, i) => (
                <button
                  key={item.name}
                  aria-pressed={q.op === i}
                  onClick={() => {
                    jump(path.findIndex((v) => v.op === i && (i === 3 ? v.gate : true)))
                    select('work')
                  }}
                >
                  <span>
                    {'ABC'[item.bay]}
                    {i + 1}
                  </span>
                  {item.name}
                </button>
              ))}
            </div>
            <h3>结构与打印</h3>
            <p>
              底板 {d.bed[0]} × {d.bed[1]} mm，单托盘行程 {d.travel} mm。另附独立 B09
              试台、密封垫轮廓及四件试制 STL。整线 STEP 用于核对布局。
            </p>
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
