import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Play, Pause } from 'lucide-react'
import { field, knots, overlap, spineHeight, witness, type Field } from './feed.ts'
import { feedScene } from './feedScene.ts'
import report from './feed.json' with { type: 'json' }
import { verifyHash } from './playback.ts'
import { billSlope } from '../models/crane/pattern.ts'
import './body.css'
import './wrap.css'

export async function loadFeed() {
  const res = await fetch('./physics/feed.bin')
  if (!res.ok) throw Error('missing material field')
  const buf = await res.arrayBuffer()
  await verifyHash(buf, report.hash)
  return field(buf)
}
const pct = (v: number) => (100 * v).toFixed(2) + '%'
const region = overlap()
const options = [
  ['main', '全貌'],
  ['side', '侧面'],
  ['detail', '放大标记'],
  ['order', '层序'],
] as const
export function FeedView({ data }: { data: Field }) {
  const [k, set] = useState(knots),
    [playing, play] = useState(false),
    [free, release] = useState(true)
  const [mode, select] = useState<(typeof options)[number][0]>('main')
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof feedScene> | null>(null)
  const cursor = useRef(0)
  const time = k / knots
  const w = witness(data, time)
  const turn = 2 * Math.asin(Math.sin((Math.PI * time) / 2) / Math.hypot(1, billSlope))
  useEffect(() => {
    const scene = feedScene(host.current!, data)
    view.current = scene
    return () => {
      scene.dispose()
      view.current = null
    }
  }, [data])
  useEffect(() => view.current?.update(k, free), [k, free])
  useEffect(() => {
    if (!playing) return
    const start = performance.now(),
      from = cursor.current
    let id = 0
    function frame(now: number) {
      const i = Math.min(
        cursor.current + 1,
        from + Math.floor((Math.max(now - start, 0) * knots) / 3200),
      )
      cursor.current = i === 2 * knots ? 0 : i
      set(Math.min(i, 2 * knots - i))
      if (i === 2 * knots) play(false)
      else id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [playing])
  function jump(i: number) {
    play(false)
    cursor.current = i === knots ? 0 : i
    set(i)
  }
  return (
    <main className="body-lab wrap-lab feed-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折痕实验
        </h1>
        <nav>
          <a href="?mode=wrap&step=9">第 9 步</a>
          <a href="?mode=feed" aria-current="page">
            第 17 步
          </a>
        </nav>
        <a className="mode" href="?step=17">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div ref={host} className="body-canvas" />
          <div className="body-tool modes">
            {options.map(([name, text]) => (
              <button
                key={name}
                aria-pressed={mode === name}
                onClick={() => {
                  select(name)
                  view.current?.reset(name)
                }}
              >
                {text}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            <button onClick={() => jump(0)}>直颈</button>
            <button onClick={() => jump(knots / 2)}>半程</button>
            <button onClick={() => jump(knots)}>折到底</button>
          </div>
          <div className="body-controls">
            <small>
              {mode === 'order'
                ? '透视轮廓 · 黄色为第 4 区，深蓝为第 5 区'
                : mode === 'detail'
                  ? '两点可透过纸面看见 · 滚轮调整放大倍数'
                  : '暗线随原纸移动 · 拖动旋转，滚轮缩放'}
            </small>
            <div>
              <button
                aria-label={playing ? '暂停' : '播放'}
                onClick={() => {
                  if (!playing && !cursor.current) set(0)
                  play(!playing)
                }}
              >
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <input
                type="range"
                aria-label="预折角度"
                min="0"
                max={knots}
                value={k}
                onChange={(e) => jump(e.currentTarget.valueAsNumber)}
              />
              <b>{Math.round(time * 180)}°</b>
            </div>
          </div>
        </div>
        <div className="body-readings" role="complementary" aria-label="材料变形检查">
          <h2>
            八层预折<span>局部 · 0.071 mm</span>
          </h2>
          <p>
            红色标出七道回折。保留距纸角约 3 至 63 mm 的纸，两端和支点处禁止错动。未接回尖端与颈根。
          </p>
          {mode === 'order' && (
            <div className="feed-order">
              <h3>八层重叠区 · {region.area.toFixed(2)} mm²</h3>
              <div>
                {region.stack.map(({ id }) => (
                  <b key={id}>{id}</b>
                ))}
              </div>
              <small>
                数字按原纸扇区编号，沿黄色到深蓝的方向读取。八条轮廓随折弯转动，仅标出通过层序检查的区域。
              </small>
            </div>
          )}
          <h3>同一个点去了哪里？</h3>
          <div className="wrap-choices">
            {[false, true].map((v) => (
              <button key={String(v)} aria-pressed={free === v} onClick={() => release(v)}>
                <span className={v ? 'free-mark' : 'fixed-mark'} />
                {v ? '沿纸面错动' : '锁住纸层'}
              </button>
            ))}
          </div>
          <small>
            两种方案外形相同。切换后，暗线显示对应方案的纸面位置。点「放大标记」对比两个点。
          </small>
          <div className="body-line">
            两点空间距离<b>{w.distance.toFixed(3)} mm</b>
          </div>
          <div className="body-line">
            中缝两端切线夹角<b>{((turn * 180) / Math.PI).toFixed(2)}°</b>
          </div>
          <div className="body-line">
            中缝两端高度差<b>{spineHeight(time).toFixed(2)} mm</b>
          </div>
          <h3>整个预折过程</h3>
          <div className="body-line">
            中面最大伸缩幅度
            <b className={free ? '' : 'body-risk'}>
              {free ? '≤ ' + pct(report.limit) : pct(report.lockedMid)}
            </b>
          </div>
          <div className="body-line">
            回折之外的全部厚度<b>{free ? '≤ ' + pct(report.limit) : '超过 2%'}</b>
          </div>
          <div className="body-line">
            起始回折外侧伸长<b className="body-risk">{pct(report.returnSurface)}</b>
          </div>
          <div className="body-note">
            <b>折到 180° 仍未压平</b>
            <p>
              最窄处中面半径只有 {(report.pitch / 2).toFixed(3)}{' '}
              mm，七道旧折边在起始时已超限。斜折结束时，中缝两端仍有 {spineHeight(1).toFixed(2)} mm
              高差。
            </p>
          </div>
          <small>2% 是试算筛查线。纸纤维的压密、摩擦与回弹未标定。这里仅演示预折和展开。</small>
          <a className="seq-link" href="?mode=sequence">
            看七道折痕怎样形成和压紧 →
          </a>
          <div className="wrap-links">
            <a href="?mode=wrap&step=17&cut=1">对照原八层截面</a>
            <a href="?mode=corner&step=17">内翻试折</a>
          </div>
        </div>
      </div>
    </main>
  )
}
