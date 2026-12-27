import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Pause, Play } from 'lucide-react'
import { cases, ticks } from './wrapMesh.ts'
import { wrapScene } from './wrapScene.ts'
import { cut, groups, probe, stack } from './wrapProbe.ts'
import './body.css'
import './wrap.css'

const params = new URLSearchParams(location.search)
const choice = Number(params.get('case'))
const initial =
  params.get('step') === '9'
    ? 0
    : Number.isInteger(choice) && choice >= 1 && choice < cases.length
      ? choice
      : 2
const pct = (x: number) => (x * 100).toFixed(2) + '%'
const deg = (x: number) => ((x * 180) / Math.PI).toFixed(1) + '°'
function Layers({ pitch }: { pitch: number }) {
  const { w, boundary } = cut(pitch)
  const order = [4, 1, 2, 3, 6, 7, 8, 5]
  return (
    <div className="wrap-section">
      <strong>直颈横截面 · 经过预折支点</strong>
      <svg
        role="img"
        aria-label="沿原纸追踪八层和七个折边"
        viewBox={[-1, -1.35, w + 2, 2.7].join(' ')}
      >
        <path d={'M' + boundary.map(([x, z]) => x + ',' + -z).join('L') + 'Z'} fill="#18776f" />
        {order.map((id, i) => (
          <g key={id} transform={'translate(' + w / 2 + ',' + (i - 3.5) * pitch + ')'}>
            <rect x="-.064" y={-pitch * 0.48} width=".128" height={pitch * 0.96} fill="#fffaf1" />
            <text
              x="0"
              y="0"
              style={{ fontSize: Math.min(0.13, pitch * 0.86) }}
              fill="#80391b"
              fontWeight="600"
              textAnchor="middle"
              dominantBaseline="central"
            >
              {id}
            </text>
          </g>
        ))}
      </svg>
      <small>数字沿纸面从一个自由边排到另一个。按 1 到 8 追踪同一张纸。</small>
    </div>
  )
}
export function WrapView() {
  const [index, select] = useState(initial)
  const { step, trial } = cases[index],
    neck = step === 17
  const [k, set] = useState(
    (neck && params.get('cut') === '1') || params.get('start') === '1' ? 0 : ticks,
  )
  const [slice, show] = useState(neck && params.get('cut') === '1')
  const [playing, play] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof wrapScene> | null>(null)
  const list = useMemo(() => (neck ? groups(trial.pitch) : []), [neck, trial])
  const order = useMemo(() => stack(trial.pitch), [trial])
  const p = probe(index, k, list)
  const cursor = useRef(k === ticks ? 0 : k)
  useEffect(() => {
    const scene = wrapScene(host.current!)
    view.current = scene
    return () => {
      view.current = null
      scene.dispose()
    }
  }, [])
  useEffect(() => view.current?.update(index, k), [index, k])
  useEffect(() => {
    if (!playing) return
    const start = performance.now(),
      from = cursor.current
    let id = 0
    function frame(time: number) {
      // Keep both the outbound and returning knot when pausing. Never
      // shortcut a verified interval to catch up after a slow frame.
      const i = Math.min(
        cursor.current + 1,
        from + Math.floor((Math.max(0, time - start) * ticks) / 2600),
      )
      const last = neck ? 2 * ticks : ticks
      cursor.current = i >= last ? 0 : i
      set(i >= last ? (neck ? 0 : ticks) : Math.max(0, Math.min(i, 2 * ticks - i)))
      if (i >= last) play(false)
      else id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
    // The starting knot is sampled only when playback begins.
  }, [playing, neck])
  function jump(x: number) {
    show(false)
    play(false)
    cursor.current = x === ticks ? 0 : x
    set(x)
  }
  return (
    <main className="body-lab wrap-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折边实验
        </h1>
        <nav>
          {[9, 17].map((s) => (
            <a key={s} href={'?mode=wrap&step=' + s} aria-current={s === step ? 'page' : undefined}>
              第 {s} 步
            </a>
          ))}
        </nav>
        <a className="mode" href={'?step=' + step}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div
            className="body-canvas"
            ref={host}
            style={{ visibility: slice ? 'hidden' : 'visible' }}
          />
          {slice && <Layers pitch={trial.pitch} />}
          <div className="body-tool modes">
            <button onClick={() => jump(0)}>起点</button>
            <button onClick={() => jump(ticks / 2)}>半程</button>
            <button onClick={() => jump(ticks)}>压到底</button>
          </div>
          <div className="body-tool views-body">
            <button
              onClick={() => {
                show(false)
                view.current?.reset('front')
              }}
            >
              正面
            </button>
            <button
              onClick={() => {
                show(false)
                view.current?.reset('side')
              }}
            >
              侧看
            </button>
            {neck && (
              <button
                aria-pressed={slice}
                onClick={() => {
                  jump(0)
                  show(!slice)
                }}
              >
                {slice ? '回三维' : '看八层'}
              </button>
            )}
          </div>
          <div className="body-controls">
            <small>{slice ? '拖动进度条返回三维' : '橙色为预定弯折区 · 拖动旋转，滚轮缩放'}</small>
            <div>
              <button
                aria-label={playing ? '暂停' : '播放'}
                onClick={() => {
                  show(false)
                  if (!playing && cursor.current === 0) set(0)
                  play(!playing)
                }}
              >
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <input
                type="range"
                aria-label="局部弯折进度"
                min="0"
                max={ticks}
                value={k}
                onChange={(e) => jump(e.currentTarget.valueAsNumber)}
              />
              <b>{Math.round((k * 180) / ticks)}°</b>
            </div>
          </div>
        </div>
        <div className="body-readings" role="complementary" aria-label="折边与纸层检查">
          <h2>
            {neck ? '直颈预折' : '提起前页'}
            <span>局部 · 0.071 mm</span>
          </h2>
          <p>
            {neck
              ? '保留七道回折，取原纸距尖端 6 至 36 mm 的部分。播放预折和展开，不含后续内翻。'
              : '沿横痕抬起前页，左右两半相连。两侧回折和底层未接入。'}
          </p>
          {neck && (
            <div className="wrap-choices">
              {cases.slice(1).map(({ name }, i) => (
                <button
                  key={name}
                  aria-pressed={index === i + 1}
                  onClick={() => {
                    play(false)
                    select(i + 1)
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {neck && <a href="?mode=feed">比较纸层锁定和沿纸面错动</a>}
          <a className="seq-link" href={'?mode=sequence&step=' + step}>
            追踪同一个纸角从收拢到压紧 →
          </a>
          <h3>折到了哪里？</h3>
          {neck && (
            <div className="body-line">
              层间中心距<b>{trial.pitch.toFixed(3)} mm</b>
            </div>
          )}
          <div className="body-line">
            预定弯折区宽度<b>{trial.width.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            两端绕折轴转角之差<b>{deg(p.turn)}</b>
          </div>
          {neck && (
            <>
              <div className="body-line">
                中缝两端切线夹角<b>{deg(p.deflection)}</b>
              </div>
              <div className="body-line">
                八点间距均值<b>{p.diameter.toFixed(2)} mm</b>
              </div>
              <div className="body-line">
                起点叠齐的测线<b>{order.full} / 441</b>
              </div>
              <small>
                沿直颈测量，须依序穿过全部八个原纸扇区的平坦部分。另取 441
                组材料标记，每组记录最远两点间距。
              </small>
            </>
          )}
          <h3>纸面要伸长多少？</h3>
          {neck && (
            <div className="body-line">
              预折前的回折外侧<b className="body-risk">{pct(p.old)}</b>
            </div>
          )}
          <div className="body-line">
            新折区外表面测点
            <b className={p.elongation > 0.020001 ? 'body-risk' : ''}>{pct(p.elongation)}</b>
          </div>
          {trial.slip > 0 && (
            <div className="body-line">
              直段剪切引起的主伸长
              <b className={p.tailStretch > 0.020001 ? 'body-risk' : ''}>{pct(p.tailStretch)}</b>
            </div>
          )}
          <div className="body-note">
            <b>{neck ? '未通过变形检查' : '仅前页通过局部检查'}</b>
            <p>
              {
                [
                  '这一片可以翻转，尚未验证下方的纸能否同时避让。',
                  '紧叠时七条连接边中最窄处弯得过急。',
                  '拉开层距能减轻旧折痕的变形，整叠弯曲时外层需要更多纸长。',
                  '按深度错动能保住纵向长度，但厚度方向的剪切过大。',
                  '分散到更宽的区域后，原纸只覆盖了圆弧的一部分，预折角不足。',
                ][index]
              }
            </p>
          </div>
          <small>局部实体沿全程保持分离。新旧变形分列。2% 为试算筛查线，实纸尚未标定。</small>
          <div className="wrap-links">
            <a href={'?mode=round&joint=1&packet=1&step=' + step}>截面试折</a>
            <a href={neck ? '?mode=corner&step=17' : '?mode=petal'}>
              {neck ? '追踪颈尖' : '整纸提角'}
            </a>
          </div>
        </div>
      </div>
    </main>
  )
}
