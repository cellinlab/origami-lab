import { useMemo, useRef, useEffect, useState } from 'react'
import { Play, Pause, ArrowLeft, SkipBack, SkipForward } from 'lucide-react'
import { sequenceScene } from './sequenceScene.ts'
import {
  crossings,
  assembly,
  position,
  straight,
  folded,
  tight,
  done,
  pressing,
  surfaceLine,
} from './sequence.ts'
import { type Field } from './feed.ts'
import { SequenceCut } from './SequenceCut.tsx'
import './body.css'
import './wrap.css'
import './sequence.css'

const nodes = [
  [0, '展开', '取出将来形成颈部的纸角。红带标出七道折痕的最终位置。'],
  [24, '6 收拢', '沿角平分线合起两面。在这块纸上只有中缝转动。'],
  [48, '7–8 预折', '先折正面的斜边。第 8 步的顶角在这块纸之外。'],
  [72, '9 展开', '把正面斜边打开，回到收拢后的状态。'],
  [96, '9 提角', '跟着正面提角，两侧向内收。画面只显示颈侧的一道回折，翼尖在画外。'],
  [120, '10 背面预折', '在背面压出对应的折痕。'],
  [144, '10 展开', '打开背面的预折。'],
  [168, '10 提角', '背面的回折合起，正面保持不动。'],
  [192, '11 收窄', '两层绕同一条轴翻转，外层随转角增加弯曲区的宽度。'],
  [216, '12 背面收窄', '另一面重复收窄。第 13、14 步立尾时，这个纸角本身不增加折痕。'],
  [240, '15 打开', '打开中缝，保留两边已经收窄的折痕。'],
  [straight, '16 立颈', '把中缝反折，收成八层。颈根在画外，这里跟随纸角观察。'],
  [folded, '17 预折', '转到 180°，保留宽弯曲区。黄带表示本次斜折的范围。'],
  [tight, '17 压紧', '角度保持 180°，逐渐收窄弯曲区。切到截面，观察里外两层。'],
  [tight + 24, '17 松开', '沿原来的几何路径返回。这里没有预测真实的卸载回弹。'],
  [done, '17 展开', '预折已经展开。尚未在这个模型上把鹤喙翻入颈部。'],
] as const
const pct = (v: number) => (100 * v).toFixed(2) + '%'
const modes = ['立体', '侧面', '压痕截面'] as const
export function SequenceView({ data }: { data: Field }) {
  const [k, set] = useState(new URLSearchParams(location.search).get('step') === '9' ? 84 : tight)
  const [mode, choose] = useState(
      k >= straight && new URLSearchParams(location.search).get('cut') === '1' ? 2 : 0,
    ),
    [slip, move] = useState(true),
    [playing, play] = useState(false)
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof sequenceScene> | null>(null)
  const cursor = useRef(k)
  const limits = useMemo(() => crossings(data), [data])
  const state = position(k)
  const bend = pressing(state.assembly ? 0 : state.step)
  const now = nodes.findIndex(([at]) => at >= k)
  const id = nodes[now][0] === k ? now : now - 1
  const before = nodes[Math.max(0, now - 1)][0],
    after = nodes[Math.min(nodes.length - 1, id + 1)][0]
  const strips = assembly(state.assembly ? state.step : 168)
  const strain = surfaceLine(data, state.assembly ? 0 : state.step, slip)
  useEffect(() => {
    const v = sequenceScene(host.current!)
    view.current = v
    return () => {
      view.current = null
      v.dispose()
    }
  }, [])
  useEffect(() => {
    if (mode !== 2) view.current?.update(k)
  }, [k, mode])
  useEffect(() => {
    if (!playing) return
    let id = 0,
      last = performance.now()
    function tick(t: number) {
      if (t - last >= 40) {
        const i = cursor.current + 1
        cursor.current = i
        set(i)
        last = t
        if (i >= done) {
          play(false)
          return
        }
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing])
  function jump(i: number) {
    play(false)
    cursor.current = i
    set(i)
    if (i < straight && mode === 2) select(0)
  }
  function select(i: number) {
    if (i === 2 && k < straight) jump(tight)
    if (i !== 2) view.current?.reset(i === 1)
    choose(i)
  }
  function start() {
    if (!playing && k === done) jump(mode === 2 ? straight : 0)
    play(!playing)
  }
  return (
    <main className="body-lab wrap-lab seq-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折痕实验
        </h1>
        <nav>
          <a href="?mode=petal">整纸提角</a>
          <a href="?mode=sequence" aria-current="page">
            颈部连折
          </a>
        </nav>
        <a className="mode" href={'?step=' + Math.max(6, Number.parseInt(nodes[now][1]) || 6)}>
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
          {mode === 2 && <SequenceCut step={state.assembly ? 0 : state.step} slip={slip} />}
          <div className="body-tool modes">
            {modes.map((name, i) => (
              <button key={i} aria-pressed={mode === i} onClick={() => select(i)}>
                {name}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            <button onClick={() => jump(0)}>从头看</button>
            <button onClick={() => jump(folded)}>预折</button>
            <button onClick={() => jump(tight)}>压紧</button>
          </div>
          <div className="body-controls">
            <small>
              {nodes[now][1]} · {mode === 2 ? '局部等比截面' : '拖动旋转，滚轮缩放'}
            </small>
            <div>
              <button onClick={() => jump(before)} disabled={!k} aria-label="上一个动作">
                <SkipBack size={15} />
              </button>
              <button onClick={start} aria-label={playing ? '暂停' : '播放'}>
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <button onClick={() => jump(after)} disabled={k === done} aria-label="下一个动作">
                <SkipForward size={15} />
              </button>
              <input
                type="range"
                min={0}
                max={done}
                value={k}
                aria-label="连折进度"
                onChange={(e) => jump(e.currentTarget.valueAsNumber)}
              />
              <b>
                {k} / {done}
              </b>
            </div>
          </div>
        </div>
        <div className="body-readings" role="complementary" aria-label="连折检查">
          <h2>
            {nodes[now][1]}
            <span>局部 · 0.071 mm</span>
          </h2>
          <p>{nodes[now][2]}</p>
          <div className="seq-jumps">
            {[0, 24, 96, 168, 216, 240, straight, folded, tight].map((v, i) => (
              <button key={v} aria-pressed={k === v} onClick={() => jump(v)}>
                {
                  [
                    '展开',
                    '6 收拢',
                    '9 提角',
                    '10 翻面',
                    '12 收窄',
                    '15 打开',
                    '16 立颈',
                    '17 预折',
                    '17 压紧',
                  ][i]
                }
              </button>
            ))}
          </div>
          {k < straight ? (
            <>
              <h3>七道回折</h3>
              <div className="seq-creases">
                {strips.strains.map((v, i) => (
                  <div key={i}>
                    <i
                      style={{
                        height: Math.max(1, 100 * v) + '%',
                        background: v > 0.02 ? '#c7472e' : '#167c73',
                      }}
                    />
                    <span>{i === 3 ? '中缝' : i + 1}</span>
                  </div>
                ))}
              </div>
              <div className="body-line">
                当前最大外侧伸长
                <b className={Math.max(...strips.strains) > 0.02 ? 'body-risk' : ''}>
                  {pct(Math.max(...strips.strains))}
                </b>
              </div>
              {k >= 72 && k <= 96 && (
                <div className="body-line">
                  第 6 道回折外侧伸长
                  <b className={strips.strains[5] > 0.02 ? 'body-risk' : ''}>
                    {pct(strips.strains[5])}
                  </b>
                </div>
              )}
              <small>
                从纸边依次读七条折痕，红柱表示外侧伸长超过 2%。第 9 步看第 6 根柱。中缝在第 6
                步就会超限。
              </small>
            </>
          ) : (
            <>
              <h3>斜折处 · 两个表面测点</h3>
              <div className="wrap-choices">
                {[false, true].map((v) => (
                  <button key={String(v)} aria-pressed={slip === v} onClick={() => move(v)}>
                    {v ? '压紧时继续错动' : '压紧时停止错动'}
                  </button>
                ))}
              </div>
              <div className="body-line">
                转角<b>{(180 * bend.t).toFixed(0)}°</b>
              </div>
              <div className="body-line">
                中缝两端高度差<b>{bend.rise.toFixed(3)} mm</b>
              </div>
              <div className="body-line">
                内侧压缩
                <b className={strain.inside < -0.02 ? 'body-risk' : ''}>
                  {pct(Math.max(0, -strain.inside))}
                </b>
              </div>
              <div className="body-line">
                外侧伸长
                <b className={strain.outside > 0.02 ? 'body-risk' : ''}>
                  {pct(Math.max(0, strain.outside))}
                </b>
              </div>
              <small>
                测点在截面正中，白点跟踪另外两处。压到最紧时，错动减轻了中心的变形，邻近位置的拉伸反而会增加。
              </small>
            </>
          )}
          <div className="body-note">
            <b>这条路径未通过材料检查</b>
            <p>
              截取距纸角约 3 至 63 mm 的部分。七道回折中，外侧伸长最高达 84.52%。2%
              是试算线，实纸极限待测。
            </p>
          </div>
          <div className="seq-threshold">
            <b>查看越过 2% 的前后两帧</b>
            {(
              [
                ['6 中缝外侧', limits.center],
                ['9 回折外侧', limits.lift],
                ['17 斜折内侧', limits.inside],
              ] as const
            ).map(([label, p]) => (
              <div key={label}>
                <span>{label}</span>
                {[p.previous, p.next].map((v, i) => (
                  <button
                    key={v}
                    onClick={() => jump(v)}
                    aria-pressed={v === k}
                    aria-label={label + (i ? '超限后' : '超限前')}
                  >
                    {v}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="wrap-links">
            <a href="?mode=feed">核对八层顺序</a>
            <a href="?mode=corner&step=17">独立内翻试折</a>
          </div>
        </div>
      </div>
    </main>
  )
}
