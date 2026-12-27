import { useMemo, useRef, useEffect, useState } from 'react'
import { Play, Pause, SkipBack, SkipForward, ArrowLeft } from 'lucide-react'
import { neckLessons } from './neckLessons.ts'
import { straight, folded } from './sequence.ts'
import { unfolded, opened, finish } from './tuckMesh.ts'
import { flow, rootBound } from './tuckSlip.ts'
import { straddle } from './tuckProbe.ts'
import { tuckScene, tuckModel } from './tuckScene.ts'
import { LooseReadings } from './LooseReadings.tsx'
import { flankEnd, rejoin, takeUp } from './loose.ts'
import { SpineReadings } from './SpineReadings.tsx'
import './body.css'
import './wrap.css'
import './sequence.css'
import './tuck.css'

const nodes = [
  ...neckLessons,
  [folded, '17 宽预折', '把八层纸一起斜折到 180°。保留圆弧，跳过对照路线中的强压。'],
  [unfolded, '17 展开', '沿斜折原路退回直颈，暂不计压痕残留和回弹。'],
  [opened, '17 打开中缝', '把左右两叠摊开，每侧仍有四层。接下来颈部和喙尖沿中缝朝相反方向合拢。'],
  [finish, '17 开层内翻', '同时合起两侧。橙色喙尖落到两叠青绿色颈纸之间，黄色标出交界附近的纸带。'],
] as const
const stops = [0, 96, straight, folded, unfolded, opened, 423, 438, finish]
const labels = [
  '原纸',
  '9 提角',
  '16 立颈',
  '宽预折',
  '展开',
  '开中缝',
  '内翻 ¼',
  '内翻 ½',
  '内翻终点',
]
const wideNodes = nodes.flatMap<readonly [number, string, string]>(([v, label, note]) => {
  if (v === 24) return [[v, label, '把中缝向背面移约 1.51 mm，给正面提角留出空间。']]
  if (v === flankEnd)
    return [
      [v, label, note],
      [rejoin, '10 收紧折痕', '保持两面各翻过 180°，逐渐减小弯曲区宽度，回到原来的折痕位置。'],
    ]
  return [[v > flankEnd ? v + takeUp : v, label, note]]
})
const wideStops = [0, 48, 72, 96, 168, rejoin, straight + takeUp, opened + takeUp, finish + takeUp]
const wideLabels = [
  '原纸',
  '7 预折',
  '9 展开',
  '9 提角',
  '10 背面',
  '收紧到位',
  '16 立颈',
  '开中缝',
  '内翻终点',
]
const fixedPair = straddle(),
  slidingPair = straddle((i) => flow(i).local)
const floor = rootBound()
const modes = ['立体', '近看', '层序']
const pct = (v: number) => (100 * v).toFixed(2) + '%'
function Section({ layers, moving }: Pick<ReturnType<typeof tuckModel>, 'layers' | 'moving'>) {
  const y = (z: number) => 228 - (moving ? 57 : 153) * z
  return (
    <div className="wrap-section seq-section tuck-cut">
      <svg
        viewBox="0 0 425 456"
        role="img"
        aria-label="内翻终点沿紫线的纸层分布，喙尖八层夹在上下两叠颈纸之间"
      >
        <path d="M102 5V451" stroke="#5c46a3" strokeWidth="2" />
        {(moving ? [-3, -2, -1, 0, 1, 2, 3] : [-1, 0, 1]).map((v) => (
          <g key={v}>
            <path d={`M92 ${y(v)}h10`} stroke="#5c46a3" strokeWidth="2" />
            <text x="83" textAnchor="end" y={y(v) + 5}>
              {v} mm
            </text>
          </g>
        ))}
        {layers.map(({ from, to, tip, sector }, i) => (
          <g key={i}>
            <rect
              x="112"
              width={moving ? 116 : 151}
              y={y(to)}
              height={y(from) - y(to)}
              fill={tip ? '#df6033' : '#177c75'}
            />
            {moving && (
              <path
                d={`M228 ${y((from + to) * 0.5)} L267 ${228 + (7.5 - i) * 25}`}
                stroke="#958878"
                strokeWidth=".8"
              />
            )}
            <text
              fontSize="13"
              x="274"
              y={(moving ? 228 + (7.5 - i) * 25 : y((from + to) * 0.5)) + 4}
            >
              {sector}
            </text>
          </g>
        ))}
        {[
          [0, 3],
          [4, 11],
          [12, 15],
        ].map(([a, b]) => {
          const top = moving ? 218 + (7.5 - b) * 25 : y(layers[b].to),
            bottom = moving ? 238 + (7.5 - a) * 25 : y(layers[a].from)
          return (
            <g key={a}>
              <path d={`M299 ${top}h8V${bottom}h-8`} fill="none" stroke="#857f78" />
              <text x="319" y={(top + bottom) * 0.5 + 5} fontWeight="bold">
                {a === 4 ? '喙尖 × 8' : '颈部 × 4'}
              </text>
            </g>
          )
        })}
      </svg>
      <small>纵向按实长比例 · 数字为原纸扇区编号</small>
    </div>
  )
}
export function TuckView({ moving = false, wide = false }: { moving?: boolean; wide?: boolean }) {
  const model = useMemo(() => tuckModel(moving, wide), [moving, wide])
  const end = wide ? finish + takeUp : finish
  const timeline = wide ? wideNodes : nodes
  const [k, set] = useState(wide ? 96 : end),
    [compact, compare] = useState(false),
    [mode, choose] = useState(0),
    [slip, move] = useState(true),
    [playing, play] = useState(false)
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof tuckScene> | null>(null)
  const early = wide && k <= rejoin
  const base = early ? Math.min(k, flankEnd) : wide ? k - takeUp : k
  const shift = wide ? takeUp : 0
  const refresh = (reorient = false) =>
    view.current?.update(
      base,
      mode === 1,
      slip,
      reorient,
      early ? k : -1,
      early && compact,
      mode === 3,
    )
  const now = timeline.findIndex(([i]) => i >= k)
  const prev = timeline[Math.max(0, now - 1)][0]
  const next = timeline[Math.min(timeline.length - 1, now + Number(timeline[now][0] === k))][0]
  const { local, fixed } = flow(Math.max(0, base - opened))
  const point = slip ? local : fixed
  const pair = slip ? slidingPair : fixedPair
  const gap = Math.min(...model.layers.slice(1).map(({ from }, i) => from - model.layers[i].to))
  useEffect(() => {
    const v = tuckScene(host.current!, model)
    view.current = v
    return () => {
      view.current = null
      v.dispose()
    }
  }, [model])
  useEffect(() => {
    if (mode !== 2) refresh()
  }, [k, mode, slip, compact])
  useEffect(() => {
    if (!playing) return
    if (k === end) {
      play(false)
      return
    }
    const id = window.setTimeout(
      () => {
        if (mode === 3 && k === rejoin) choose(0)
        set(k + 1)
      },
      base >= opened ? 65 : 35,
    )
    return () => clearTimeout(id)
  }, [k, playing, mode])
  function jump(i: number) {
    play(false)
    compare(false)
    set(i)
    if (mode === 3 ? i > rejoin : i !== end) choose(0)
  }
  function start() {
    if (playing) {
      play(false)
      return
    }
    if (k === end) jump(wide ? 0 : straight)
    compare(false)
    play(true)
  }
  function select(i: number) {
    if (i === 1 || i === 2) jump(end)
    choose(i)
    if (i === mode && i !== 2) refresh(true)
  }
  return (
    <main className="body-lab wrap-lab seq-lab tuck-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折痕实验
        </h1>
        <nav>
          <a href="?mode=petal">整纸提角</a>
          <a
            href={wide ? '?mode=spine&wide=1' : moving ? '?mode=spine' : '?mode=tuck'}
            aria-current="page"
          >
            {wide ? '宽折与收紧' : moving ? '移动弯曲区' : '喙尖内翻'}
          </a>
        </nav>
        <a className="mode" href={'?step=' + Math.max(6, Number.parseInt(timeline[now][1]) || 6)}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div
            ref={host}
            className="body-canvas"
            style={{ visibility: mode === 2 ? 'hidden' : 'visible' }}
          />
          {mode === 2 && <Section layers={model.layers} moving={moving} />}
          <div className="body-tool modes">
            {early && (
              <button aria-pressed={mode === 3} onClick={() => select(3)}>
                侧看
              </button>
            )}
            {modes.map((label, i) => (
              <button key={label} aria-pressed={mode === i} onClick={() => select(i)}>
                {label}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            <button onClick={() => jump(0)}>从头看</button>
            <button onClick={() => jump(opened + shift)}>开中缝</button>
            <button onClick={() => jump(end)}>终点</button>
          </div>
          <div className="body-controls">
            <small>
              {timeline[now][1]} ·{' '}
              {mode === 2
                ? '沿紫线从下往上读'
                : k === end
                  ? '紫线为层序测线，可拖动旋转'
                  : '拖动旋转，滚轮缩放'}
            </small>
            <div>
              <button onClick={() => jump(prev)} disabled={!k} aria-label="上一个动作">
                <SkipBack size={15} />
              </button>
              <button onClick={start} aria-label={playing ? '暂停' : '播放'}>
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <button onClick={() => jump(next)} disabled={k === end} aria-label="下一个动作">
                <SkipForward size={15} />
              </button>
              <input
                type="range"
                min={0}
                max={end}
                value={k}
                aria-label="内翻进度"
                onChange={(e) => jump(e.currentTarget.valueAsNumber)}
              />
              <b>
                {k} / {end}
              </b>
            </div>
          </div>
        </div>
        <div className="body-readings" role="complementary" aria-label="内翻检查">
          <h2>
            {timeline[now][1]}
            <span>
              {moving ? (
                early && !compact && k <= flankEnd ? (
                  <b className="loose-ok">局部 · 伸缩通过</b>
                ) : (
                  <b className="body-risk">材料未通过</b>
                )
              ) : (
                '纸角 · 0.071 mm'
              )}
            </span>
          </h2>
          <p>
            {k === 0
              ? '截取将来形成颈部的纸角，纸厚 0.071 mm。橙色部分将翻成喙尖。'
              : early && compact
                ? '对照原来的窄折。收紧期间对照组保持原有角度和半径。'
                : timeline[now][2]}
          </p>
          <div className="seq-jumps">
            {(wide ? wideStops : stops).map((v, i) => (
              <button key={v} aria-pressed={v === k} onClick={() => jump(v)}>
                {(wide ? wideLabels : labels)[i]}
              </button>
            ))}
          </div>
          {k === end && (
            <>
              <h3>
                终点 · {model.layers.length} 层{' '}
                <button className="measure-toggle" onClick={() => select(mode === 2 ? 1 : 2)}>
                  {mode === 2 ? '看测线' : '看层序'}
                </button>
              </h3>
              <div className="tuck-sectors">
                {model.layers.map(({ tip, sector }, i) => (
                  <b key={i} className={tip ? 'bill' : ''}>
                    {sector}
                  </b>
                ))}
              </div>
              <small>
                沿紫线从 −z 到 +z 读原纸扇区。{moving && '紫线斜穿曲面，色条长度不等于纸厚。'}
                测线位置为 ({model.at.join(', ')}) mm，线上最小层间隙 {(gap * 1000).toFixed(1)} μm。
              </small>
            </>
          )}
          {early ? (
            <>
              <div className="wrap-choices loose-choice">
                <button
                  aria-pressed={!compact}
                  onClick={() => {
                    play(false)
                    compare(false)
                  }}
                >
                  先留宽度
                </button>
                <button
                  aria-pressed={compact}
                  onClick={() => {
                    play(false)
                    compare(true)
                  }}
                >
                  原来窄折
                </button>
              </div>
              <LooseReadings frame={k} jump={jump} compact={compact} />
            </>
          ) : moving ? (
            <SpineReadings frame={base} wide={wide} jump={jump} />
          ) : (
            k >= opened && (
              <>
                <h3>中缝两侧的变形</h3>
                <div className="wrap-choices">
                  <button onClick={() => move(false)} aria-pressed={!slip}>
                    固定纸面标记
                  </button>
                  <button onClick={() => move(true)} aria-pressed={slip}>
                    允许横向错动
                  </button>
                </div>
                <div className="body-line">
                  喙与直颈的夹角<b>{((fixed.turn * 180) / Math.PI).toFixed(2)}°</b>
                </div>
                <div className="body-line">
                  喙侧横向压缩
                  <b className={point.compression > 0.02 ? 'body-risk' : ''}>
                    {pct(point.compression)}
                  </b>
                </div>
                <div className="body-line">
                  颈侧横向伸长
                  <b className={point.stretch > 0.02 ? 'body-risk' : ''}>{pct(point.stretch)}</b>
                </div>
                <small>
                  沿中缝从交点向两端各量 6 mm。读数取中面，立体图的白点追踪中缝两旁各 0.75 mm
                  的原纸位置，可透视。
                </small>
              </>
            )
          )}
          {!moving && (
            <div className="seq-threshold">
              <div>
                <span>{slip ? '错动' : '固定'}时喙侧越过 2%</span>
                {pair.map((i, j) => (
                  <button
                    key={i}
                    aria-label={'喙侧压缩超限' + (j ? '后' : '前')}
                    aria-pressed={k === i}
                    onClick={() => jump(i)}
                  >
                    {i}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="body-note">
            <b>完整路径的材料检查未通过</b>
            {!moving && k === end && (
              <p>
                保持颈侧曲面和两端位置，中面上原长 {floor.width} mm 的横线至少要走{' '}
                {floor.length.toFixed(3)} mm。即使重新分配错动，也有位置要伸长至少{' '}
                {(Math.floor(floor.strain * 1000) / 10).toFixed(1)}%。
              </p>
            )}
            <p>
              标称纸厚 0.071 mm。这块纸角的内翻运动未检出穿透，但局部变形过大。2%
              是试算线，真纸极限待测。画面省略纸尖最末 3 mm 和身体，不能据此验收整张纸。
            </p>
          </div>
          {moving && (
            <a className="body-link" href={wide ? '?mode=spine' : '?mode=spine&wide=1'}>
              {wide ? '查看原来窄折的完整过程' : '第 9 步先留宽度再收紧'} →
            </a>
          )}
          <a className="body-link" href={moving ? '?mode=tuck' : '?mode=spine'}>
            {moving ? '对照原来的固定弯曲区' : '查看移动弯曲区的修正'} →
          </a>
          <div className="wrap-links">
            <a href="?mode=sequence&cut=1">对照强压路径</a>
            <a href="?mode=petal">看第 9 步整纸</a>
          </div>
        </div>
      </div>
    </main>
  )
}
