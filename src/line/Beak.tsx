import { useEffect, useRef, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import { spaceMesh, spaced, balanceHash } from '../physics/space.ts'
import { loadReform, read } from '../physics/WarpView.tsx'
import { tools, actions, advance, cursor, times, gates, type Neck } from './beak.ts'
import { drawBeak, views } from './beakScene.ts'
import './line.css'

export async function loadBeak() {
  const [shape, carrier] = await Promise.all([loadReform(), read('balance', balanceHash)])
  return spaceMesh(spaced(shape, carrier))
}
export function Beak({ sheet }: { sheet: Neck }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<ReturnType<typeof drawBeak> | null>(null)
  const plan = useMemo(() => tools(sheet), [sheet])
  const [t, set] = useState(15.8),
    [playing, run] = useState(false),
    [view, select] = useState(0)
  const [fault, inject] = useState(-1),
    [alarm, trip] = useState(false)
  const { index, step } = cursor(t)
  const q = useMemo(() => plan.read(index), [plan, index])
  const [title, desc] = actions[step]
  const end = times.at(-1)!
  const pos = useRef(t)
  function jump(time: number, play = false, fail = -1) {
    pos.current = time
    set(time)
    run(play)
    inject(fail)
    trip(false)
  }
  useEffect(() => {
    const drawing = drawBeak(canvas.current!, sheet, plan, q)
    scene.current = drawing
    return () => drawing.dispose()
  }, [sheet, plan])
  useEffect(() => scene.current?.update(q), [q])
  useEffect(() => scene.current?.view(view), [view])
  useEffect(() => {
    if (!playing) return
    let id = 0,
      last = performance.now()
    function tick(now: number) {
      const next = advance(pos.current, Math.min(0.1, Math.max(0, (now - last) / 1000)), fault)
      last = now
      pos.current = next.t
      set(next.t)
      if (next.halt || next.t === end) {
        run(false)
        trip(next.halt)
      } else id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, fault, end])
  const states = [
    ['侧夹指', index < 3 ? '靠近' : index <= 123 ? '保持' : index < 125 ? '退出' : '退清'],
    [
      '双吸头',
      index < 1
        ? '靠近'
        : index <= 125
          ? '吸持'
          : index < 149
            ? '开缝'
            : index <= 150
              ? '张开'
              : index < 210
                ? '回合'
                : '保持',
    ],
    [
      '推杆',
      index <= 149
        ? '待命'
        : index < 150
          ? '进杆'
          : index <= 210
            ? '侧推'
            : index < 211
              ? '退出'
              : '退清',
    ],
  ]
  return (
    <main className="line-page cell-page">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <span>C 站 · 折喙</span>
        <a href="?mode=line&station=overview-C">
          <ArrowLeft size={16} />
          返回整线
        </a>
      </header>
      <div className="line-layout">
        <section className="line-canvas">
          <canvas ref={canvas} aria-label="颈部开缝、预折夹指与横移推杆，拖动旋转，滚轮缩放" />
          <div className="line-top">
            <div className="line-views">
              {views.map((v, i) => (
                <button
                  key={v}
                  aria-pressed={view === i}
                  onClick={() => (i === view ? scene.current?.view(i) : select(i))}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          <div className="line-bottom">
            <div className="line-status">
              <b>{alarm ? '暂停 · ' + gates[fault].reason : title}</b>
              <span>
                动作 {step + 1} / {times.length}
              </span>
            </div>
            <div className="line-controls">
              <button aria-label="从头播放" onClick={() => jump(0, true)}>
                <RotateCcw />
              </button>
              <button
                aria-label="上个动作"
                disabled={t === 0}
                onClick={() => jump(times[step - 1])}
              >
                <ChevronLeft />
              </button>
              <button
                className="line-play"
                aria-label={playing ? '暂停' : '播放'}
                disabled={alarm}
                onClick={() => (playing ? run(false) : jump(t === end ? 0 : t, true, fault))}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                aria-label="下个动作"
                disabled={t === end}
                onClick={() => jump(times[step + (times[step] === t ? 1 : 0)])}
              >
                <ChevronRight />
              </button>
              <input
                aria-label="折喙进度"
                type="range"
                min={0}
                max={end}
                step=".01"
                value={t}
                onChange={(e) => jump(+e.target.value)}
              />
            </div>
            <p>72 μm 颈部裁片 · 按给定纸形演示，吸力与回弹待验证</p>
          </div>
        </section>
        <section className="line-info">
          <div className="line-card">
            <small>教程 17　/　C17 · 折喙试台</small>
            <h2>{title}</h2>
            <strong>双面吸附 · 两轴侧推</strong>
            <p>{desc}</p>
            <dl>
              {['吸口间距', '球心 X', '球心 Y'].map((s, i) => (
                <div key={s}>
                  <dt>{s}</dt>
                  <dd>
                    {[q.pads[0].face.distanceTo(q.pads[1].face), q.ball.x, q.ball.y][i].toFixed(2)}{' '}
                    <small>mm</small>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="cell-states">
              {states.map(([name, state]) => (
                <div key={name}>
                  <span>{name}</span>
                  <b>{alarm ? '停机' : state}</b>
                </div>
              ))}
            </div>
            <p className="cell-sample">颈部节点 {q.k.toFixed(1)}　·　裁片占整纸 13.82%</p>
            <h3>折喙动作</h3>
            <div className="line-list">
              {actions.map(([name], i) => (
                <button key={name} onClick={() => jump(times[i])} aria-pressed={i === step}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {name}
                </button>
              ))}
            </div>
            <div className={'line-gate' + (alarm ? ' tripped' : '')}>
              <b>{alarm ? '模拟停机 · ' + gates[fault].reason : '故障演练'}</b>
              <p>{alarm ? gates[fault].hold : '选择异常情况，观察哪一步会停下。未连接实机。'}</p>
              {fault < 0 ? (
                <div className="cell-faults">
                  {gates.map((g, i) => (
                    <button key={g.reason} onClick={() => jump(times[g.at - 1], true, i)}>
                      {g.reason}
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={() => jump(t)}>结束演练</button>
              )}
            </div>
            <h3>台面与纸层</h3>
            <p>
              把颈部架高到 24 mm 后，开缝时下页距台面至少 11.21
              mm。试台只显示颈部和工具，裁片仍有局部变形超限。
            </p>
            <a className="line-download" href="?mode=warp&space=1&stack=1">
              查看纸层变形实验 ↗
            </a>
            <h3>推杆滑座与图纸</h3>
            <p>
              两轴滑座的纵向行程约 28.27 mm，横向补偿约 3.42
              mm。选择「试台」看安装位置。驱动和气路尚未装配。
            </p>
            <a className="line-download" href="./line/C17.zip" download>
              <ArrowDownToLine size={18} />
              下载 STEP、STL 和行程表
            </a>
          </div>
        </section>
      </div>
    </main>
  )
}
