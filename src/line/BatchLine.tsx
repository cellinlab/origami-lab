import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, Check, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { batchCourse, batchFrame, startDrop, stride, seats } from './batch.ts'
import {
  initial,
  toStation,
  advanceRun,
  currentRequest,
  virtualInput,
  logCSV,
} from './controller.ts'
import { feedEnd, magazine, type Pick } from './feeder.ts'
import { formStart, gatherStart, leafStart, type Stop } from './cycle.ts'
import { arriveAt, liftAt, takeStart, withdrawAt, foldedAt, landedAt } from './preform.ts'
import { delivered } from './output.ts'
import { edgeX, type FormSheet } from './preformSheet.ts'
import type { GatherSpline } from './gather.ts'
import { drawLine, type View } from './scene.ts'
import './auto.css'
import './batch.css'

const b = formStart + feedEnd
const route = [
  [0, 'A', '取纸与单张检测'],
  [feedEnd, 'A', '平纸压痕'],
  [leafStart + feedEnd, 'A', '双向折边'],
  [gatherStart + feedEnd, 'A', '收角与送纸'],
  [b, 'B', '侧折与顶折'],
  [b + liftAt, 'B', '提角与托杆接力'],
  [b + foldedAt, 'B', '翻面与背面试提'],
  [b + withdrawAt, 'B', '移载至 C 站'],
  [b + arriveAt, 'C', '探位与取件'],
  [startDrop, 'C', '夹架分位下料'],
  [startDrop + delivered, 'C', '空托盘回程'],
] as const
const total = 2 * stride
function follow(q: Stop): View {
  if (q.release !== undefined) return 'output'
  if (q.feed) return 'feed'
  if (q.form !== undefined) {
    if (q.form >= takeStart) return 'take'
    if ((q.form >= liftAt && q.form <= foldedAt) || (q.form >= landedAt && q.form < withdrawAt))
      return 'profile'
    return 'form'
  }
  return q.gather !== undefined ? 'gather' : q.leaf !== undefined ? 'leaf' : 'press'
}
const query = new URLSearchParams(location.search)
const quick = query.get('drop')
export function BatchLine({ spline, sheet }: { spline: GatherSpline; sheet: FormSheet }) {
  const [second, setPick] = useState<Pick>(query.has('double') ? 2 : 1)
  const [missing, inject] = useState('')
  const [rate, speed] = useState(quick ? 4 : 16)
  const [camera, select] = useState<'auto' | 'all' | 'top'>('auto')
  const [playing, play] = useState(query.has('run'))
  const course = useMemo(() => batchCourse(second), [second])
  const [state, set] = useState(() =>
    quick === '2' || quick === '1'
      ? toStation(course, startDrop + (quick === '2' ? stride : 0))
      : initial(),
  )
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof drawLine> | null>(null)
  const done = state.phase === 'done',
    stopped = state.phase === 'tripped',
    running = playing && !stopped && !done
  const gate = currentRequest(state, course)
  const error = stopped ? state.log.at(-1)?.fault : undefined
  const q = batchFrame(state.pos, second)
  const n = q.batch!,
    local = state.pos - n * stride
  const active = route.findLastIndex(([i]) => i <= local)
  const focus = camera !== 'auto' ? camera : !state.pos ? 'all' : follow(q)
  const label = done
    ? '两张试片已送达'
    : stopped
      ? '联锁停机'
      : !state.pos
        ? '两张连续试运行'
        : route[active][2]
  const confirmed = (id: string) => state.log.some((e) => e.id === id && e.result === 'ack')
  const occupied = [confirmed('1/O-10'), confirmed('2/O-10')]
  const request = state.phase === 'waiting' ? gate.signal : q.action
  const offset = useMemo(() => Math.abs(edgeX(sheet.skin(sheet.last))), [sheet])
  const remaining = magazine.count - n - (local > 5 ? (n ? second : 1) : 0)
  const ready = !state.pos && !playing
  const busy = state.log.filter((e) => e.result === 'ack').length
  useEffect(() => {
    const r = drawLine(
      canvas.current!,
      batchFrame(0),
      undefined,
      spline,
      sheet,
      second,
      false,
      true,
    )
    renderer.current = r
    return () => r.dispose()
  }, [spline, sheet, second])
  useEffect(() => {
    renderer.current?.update(
      q,
      q.release === undefined,
      error === '下吸座失压' || error === '底层失压',
      error === '一侧未吸住',
      error,
      true,
    )
  }, [state.pos, error, second, sheet])
  useEffect(() => renderer.current?.view(focus), [focus, second, sheet])
  useEffect(() => {
    if (!running) return
    let stamp = performance.now(),
      id = 0
    const read = virtualInput(missing, course)
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(125, now - stamp)) * rate
      stamp = now
      set((s) => advanceRun(s, dt, read, course))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [running, course, rate, missing])
  function jump(at: number) {
    if (stopped || done || state.pos >= at) return
    select('auto')
    set(toStation(course, at, missing))
    play(true)
  }
  function reset() {
    play(false)
    set(initial())
    select('auto')
    inject('')
  }
  return (
    <main className="line-page auto batch">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <span>折鹤流水线</span>
        <a href="?mode=line&auto=1">单张调试</a>
        <a href="./">返回教程</a>
      </header>
      <div className="line-layout">
        <section className="line-canvas">
          <canvas ref={canvas} aria-label="两张试片连续经过三工位，拖动旋转，滚轮缩放" />
          <div className="line-top">
            <div className="line-views">
              {(
                [
                  ['auto', '跟随工序'],
                  ['all', '整线'],
                  ['top', '俯视'],
                ] as const
              ).map(([v, t]) => (
                <button key={v} aria-pressed={camera === v} onClick={() => select(v)}>
                  {t}
                </button>
              ))}
            </div>
            <span className="stock" data-empty={stopped}>
              {done
                ? '两托已满'
                : stopped
                  ? '保持原位'
                  : focus === 'profile'
                    ? '带纸 · 半剖'
                    : '试片 0' + (n + 1) + ' / 02'}
            </span>
          </div>
          <div className="line-bottom">
            <div className="line-status">
              <b>{error ?? (done ? '两张试片留在托架，空托盘已归位' : request)}</b>
              <span>
                {Math.floor(state.pos)} / {total}
              </span>
            </div>
            <progress value={state.pos} max={total} aria-label="整线进度" />
            <div className="line-controls">
              <button
                className="line-play"
                disabled={stopped}
                onClick={() => {
                  if (done) reset()
                  play(!running)
                }}
              >
                {running ? <Pause /> : <Play />}
                {stopped
                  ? '已锁定'
                  : running
                    ? '暂停'
                    : done
                      ? '重放两张'
                      : state.pos
                        ? '继续'
                        : '启动整线'}
              </button>
              <button aria-label="复位演示" title="复位演示" onClick={reset}>
                <RotateCcw />
              </button>
              <label>
                预览速度{' '}
                <select value={rate} onChange={(e) => speed(+e.target.value)}>
                  {[1, 2, 4, 8, 16, 32].map((r) => (
                    <option value={r} key={r}>
                      {r}×
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </section>
        <section className="line-info">
          <div className="line-card">
            <small className={stopped ? 'attention' : ''}>
              {done
                ? '试运行结束'
                : stopped
                  ? '联锁停机'
                  : running
                    ? '自动运行'
                    : state.pos
                      ? '已暂停'
                      : '准备就绪'}
              　/　虚拟设备
            </small>
            <h2>{label}</h2>
            <p>
              {stopped
                ? gate.id + ' · ' + error + '。后续动作已锁定。'
                : done
                  ? '远位与近位各保留一张试片，清盘后才能开始下一批。未折出整鹤。'
                  : q.release !== undefined
                    ? local > startDrop + delivered
                      ? '夹架已撤回。空托盘从 C 站经 B 站返回 A 站。'
                      : '四对夹指把试片送到' +
                        (n ? '近位' : '远位') +
                        '。四处软托承重后才能松夹，空架升高再退回。'
                    : n
                      ? '第一张保留在远位。按降低 72 μm 的纸堆高度取第二张，试折后送到近位。'
                      : '从纸仓逐张取纸，经 A 站预折、B 站试折，再由 C 站夹架依次送到两个托位。出料为试片。'}
            </p>
            <div className="batch-stats" aria-label="纸张与托位状态">
              <div>
                纸仓余量<b>{remaining} 张</b>
              </div>
              {seats.map((y, i) => (
                <div key={y} data-full={occupied[i]}>
                  {i ? '近位' : '远位'} · 0{i + 1}
                  <b>{occupied[i] ? '已收件' : n === i && state.pos ? '待确认' : '空闲'}</b>
                </div>
              ))}
            </div>
            <div className="batch-label">
              工序快进{' '}
              <span>
                {busy} / {course.gates.length} 项确认
              </span>
            </div>
            {([0, 1] as const).map((i) => (
              <div className="batch-row" key={i}>
                <b>0{i + 1}</b>
                {(
                  [
                    [1, '取纸'],
                    [b + liftAt, '试折'],
                    [b + takeStart, '取件'],
                    [startDrop, i ? '近位' : '远位'],
                  ] as const
                ).map(([pos, name]) => {
                  const target = i * stride + pos
                  const passed = state.pos >= target
                  return (
                    <button
                      key={target}
                      disabled={stopped || done || passed}
                      data-past={passed}
                      onClick={() => jump(target)}
                      aria-label={'第' + (i + 1) + '张' + name}
                    >
                      {name}
                      {passed ? <Check /> : <ChevronRight />}
                    </button>
                  )
                })}
              </div>
            ))}
            <div className="batch-status">
              <small>整鹤完成 0 张</small>
              <p>
                第 9 步试折后，边距仍有 {offset.toFixed(2)} mm。夹架只转运试片。第 17
                步尚在颈部裁片上验证。
              </p>
              <a href="?mode=line&inspect=1&draw=3&run=1">第 9 步收边验收 ↗</a>
              <a href="?mode=line&station=C">第 17 步折喙 ↗</a>
            </div>
            <label className="sim-fault">
              第二次取纸
              <select
                disabled={!ready}
                value={second}
                onChange={(e) => setPick(+e.target.value as Pick)}
              >
                <option value={1}>单张 · 72 μm</option>
                <option value={2}>误吸双张 · 144 μm</option>
              </select>
            </label>
            <label className="sim-fault">
              模拟信号丢失
              <select disabled={!ready} value={missing} onChange={(e) => inject(e.target.value)}>
                <option value="">全部模拟正常</option>
                {course.gates.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.id} · {g.fault}
                  </option>
                ))}
              </select>
            </label>
            <a className="bench-link" download href="./line/C14.zip">
              <ArrowDownToLine size={16} />
              整机 STEP 与五种试配 STL
            </a>
            <a
              className="bench-link"
              download="C14-log.csv"
              href={
                'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(logCSV(state, course))
              }
            >
              <ArrowDownToLine size={16} />
              导出本轮记录
            </a>
            <p>
              150 mm 方纸，厚度取 72
              μm。假设松夹后保持纸形，未实测回弹与摩擦。预览时间与实际节拍无关。
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}
