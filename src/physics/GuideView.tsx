import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react'
import { guideScene } from './guideScene.ts'
import { guide, front, back, aligned, compact, finish } from './guide.ts'
import {
  gate,
  sample,
  billStation,
  stationAt,
  lineEnd,
  billHeight,
  layers,
  edgeOffset,
  feedProbes,
  parallelLimit,
} from './pleatProbe.ts'
import { sectionExtent } from './pleat.ts'
import './body.css'
import './corner.css'
import './petal.css'
import './roll.css'
import './guide.css'

// An unfolded precrease traverses exactly the same nodes in reverse.
const events = [
  [0, '平纸'],
  [24, '合中缝'],
  [front, '正面预折'],
  [24, '展开'],
  [front, '9 提角'],
  [back, '背面预折'],
  [front, '展开背面'],
  [back, '10 背面'],
  [aligned, '移动折痕'],
  [compact, '缩短回弯'],
  [376, '11 收窄'],
  [432, '12 背面'],
  [460, '15 打开'],
  [finish, '16 合颈'],
] as const
const labels = [0],
  frames = [0]
for (let i = 1; i < events.length; i++) {
  const goal = events[i][0]
  while (frames.at(-1) !== goal) {
    const k = frames.at(-1)!
    frames.push(k + Math.sign(goal - k))
  }
  labels.push(frames.length - 1)
}
const last = frames.length - 1
const cuts = [
  [billStation, billHeight, '折喙线'],
  [52, gate, '52 mm'],
  [sample, gate, '八层窗口'],
] as const
function Profile({ x, h, k }: { x: number; h: number; k: number }) {
  const profile = useMemo(() => {
    const extent = sectionExtent(x),
      p = guide(k)
    const pts = Array.from({ length: 1601 }, (_, i) => p.at(x, extent * (i / 800 - 1)))
    const a = pts.map((q) => q.v),
      b = pts.map((q) => q.u)
    const lo = Math.min(...a),
      hi = Math.max(...a),
      bot = Math.min(...b),
      top = Math.max(...b)
    const scale = Math.min(265 / (hi - lo), 130 / (top - bot))
    const px = (v: number) => 150 + (v - (lo + hi) / 2) * scale
    const py = (u: number) => 80 + (u - (bot + top) / 2) * scale
    return {
      front: pts
        .slice(800)
        .map((q) => [px(q.v), py(q.u)].join(','))
        .join(' '),
      back: pts
        .slice(0, 801)
        .map((q) => [px(q.v), py(q.u)].join(','))
        .join(' '),
      px,
      py,
    }
  }, [x, k])
  const { px, py } = profile
  const hits = k === finish ? layers(x, h) : []
  const valid = hits.map((p) => p.sector).join('') === '41236785'
  return (
    <>
      <svg role="img" aria-label="白线投影与紫色测线" viewBox="0 0 300 160">
        <polyline points={profile.front} fill="none" stroke="#c54422" strokeWidth="1.6" />
        <polyline points={profile.back} fill="none" stroke="#176765" strokeWidth="1.6" />
        {k === finish && (
          <>
            <path d={'M10 ' + py(-h) + ' H290'} stroke="#743193" strokeDasharray="4 2" />
            {hits.map(({ v }, i) => (
              <circle key={i} cx={px(v)} cy={py(-h)} fill="#743193" r="2.3" />
            ))}
          </>
        )}
      </svg>
      {k === finish ? (
        <>
          <div className="pleat-hits">
            <b>{hits.length} 层</b>
            {hits.map(({ sector }, i) => (
              <span key={i} className={sector >= 5 ? 'warm' : ''}>
                {sector}
              </span>
            ))}
          </div>
          <p>
            {valid
              ? '这里的原纸分区顺序符合教程，但位置靠近裁片根部。'
              : hits.length === 8
                ? '穿过八层，原纸分区与教程不同。'
                : '测线没有穿过完整的八层。'}
            数字表示原纸分区。
          </p>
        </>
      ) : (
        <p>白线沿固定的原纸横截面移动。图中两色是中面在截面平面上的投影。</p>
      )}
    </>
  )
}
export function GuideView() {
  const el = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof guideScene> | null>(null)
  const [t, set] = useState(last),
    [run, toggle] = useState(false),
    [x, move] = useState(billStation),
    [h, raise] = useState(billHeight)
  const k = frames[t],
    idx = labels.findIndex((a) => a >= t),
    stage = events[idx][1]
  const feed = feedProbes(k)
  const onLine = k === finish && x === stationAt(h) && h <= lineEnd
  function go(v: number, play = false) {
    set(v)
    toggle(play)
  }
  function cut(X: number, H: number) {
    move(X)
    raise(H)
    go(last)
  }
  useEffect(() => {
    const v = guideScene(el.current!)
    view.current = v
    return () => {
      v.dispose()
      view.current = null
    }
  }, [])
  useEffect(() => view.current?.update(k, x, h), [k, x, h])
  useEffect(() => {
    if (!run) return
    const timer = setInterval(() => set((i) => Math.min(i + 1, last)), 40)
    return () => clearInterval(timer)
  }, [run])
  useEffect(() => {
    if (t >= last) toggle(false)
  }, [t])
  return (
    <main className="body-lab corner petal roll guide">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a aria-current="page" href="?mode=guide">
            收窄
          </a>
          <a href="?mode=roll">回弯</a>
          <a href="?mode=kami&step=17&pose=open">折喙</a>
        </nav>
        <a className="mode" href="?step=16">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={el} />
          <div className="body-tool modes">
            <button onClick={() => go(0, true)}>重播</button>
            <button onClick={() => go(labels[7], true)}>从收窄前看</button>
          </div>
          <div className="body-tool views-body">
            {['斜看', '侧看', '沿中缝'].map((v, i) => (
              <button key={v} onClick={() => view.current?.aim(i)}>
                {v}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>{stage} · 72 μm 纸角 · 拖动旋转，滚轮缩放</small>
            <div>
              <button
                aria-label={run ? '暂停' : '播放'}
                onClick={() => go(t === last ? 0 : t, !run)}
              >
                {run ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button aria-label="上一帧" disabled={!t} onClick={() => go(t - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                aria-label="收窄与合颈进度"
                min={0}
                max={last}
                value={t}
                onChange={(e) => go(+e.target.value)}
              />
              <button aria-label="下一帧" disabled={t === last} onClick={() => go(t + 1)}>
                <ChevronRight size={16} />
              </button>
              <span>
                {t} / {last}
              </span>
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>八层纸叠在哪里？</h2>
          <p>白线跟随纸角，紫线在合颈后穿过纸层。切换三个位置，比较从左到右遇到的原纸分区。</p>
          <div className="landmarks">
            {cuts.map(([X, H, title]) => (
              <button
                key={title}
                aria-pressed={X === billStation ? onLine : k === finish && X === x && H === h}
                onClick={() => cut(X, H)}
              >
                {title}
              </button>
            ))}
          </div>
          <Profile x={x} h={h} k={k} />
          <div className="body-line">
            <span>距原纸尖端的轴向距离</span>
            <b>{x.toFixed(2)} mm</b>
          </div>
          <input
            aria-label="轴向检查位置"
            type="range"
            min={16}
            max={63}
            step=".01"
            value={x}
            onChange={(e) => cut(+e.target.value, h)}
          />
          <div className="body-line">
            <span>测线距中缝的投影距离</span>
            <b>{h.toFixed(2)} mm</b>
          </div>
          <input
            aria-label="距中缝的投影距离"
            type="range"
            min={0.1}
            max={10.5}
            step=".01"
            value={h}
            onChange={(e) => cut(x, +e.target.value)}
          />
          <div className="body-note">
            <b>第 17 步还不能接上</b>
            <p>喙根距尖端 20.68 mm。沿斜折线从距中缝 0.10 mm 处查到外缘，整段都只穿过两层。</p>
            <label>
              沿折喙线移动测线
              <input
                type="range"
                min={0.1}
                max={lineEnd}
                step="any"
                value={onLine ? h : billHeight}
                aria-valuetext={onLine ? h.toFixed(2) + ' mm' : '拖动回到折喙线'}
                onChange={(e) => cut(stationAt(+e.target.value), +e.target.value)}
              />
            </label>
            <a className="guide-origin" href="?mode=warp">
              检查紧折方案的剪切和层序 →
            </a>
            <a className="guide-origin" href="?mode=register">
              查看折喙线对应的原纸位置 →
            </a>
          </div>
          <p>
            按 2% 伸缩试算线，七道折痕平行于中缝、八层平片按原分区叠好时，距尖端至少需要{' '}
            {parallelLimit().distance.toFixed(2)} mm。
          </p>
          <h3>跟着同一个纸角折</h3>
          <div className="landmarks">
            {[0, 4, 7, 8, 9, 10, 11, 12, 13].map((i) => (
              <button key={i} aria-pressed={t === labels[i]} onClick={() => go(labels[i])}>
                {events[i][1]}
              </button>
            ))}
          </div>
          <p>
            裁片包含尖端，身体在裁片外。第 10
            步后额外移动折痕，使它们平行于中缝。这个动作改变了教程中的折线方向。
          </p>
          <div className="body-line">
            <span>正面纸边偏差</span>
            <b>{edgeOffset(k).toFixed(2)} mm</b>
          </div>
          <p>在原纸边 40 mm 处量到中线的投影距离。第 9 步末为 3.77 mm，移动折痕后增至 25.61 mm。</p>
          <h3>第 11 步要留多少滑动量？</h3>
          <p>同心弯折时，外圈走得更远。下列读数只跟踪正面收窄带，收窄后保留终值。</p>
          <div className="body-line">
            <span>层间错动</span>
            <b>{feed.slip.toFixed(3)} mm</b>
          </div>
          <div className="body-line">
            <span>锁住纸层时的压缩</span>
            <b>{(100 * feed.locked).toFixed(2)}%</b>
          </div>
          <div className="body-line">
            <span>允许滑动时的压缩</span>
            <b>{(100 * feed.free).toFixed(2)}%</b>
          </div>
          <p>这里假设自由滑动，未标定纸张摩擦、预压和回弹。2% 是伸缩试算线。</p>
        </div>
      </div>
    </main>
  )
}
