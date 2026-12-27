import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react'
import { verifyHash } from './playback.ts'
import { petalScene } from './petalScene.ts'
import {
  decodePetal,
  retained,
  resolution,
  reliefResolution,
  readings,
  residuals,
  witnessKnot,
  gatherKnot,
  compression,
  type Petal,
} from './petal.ts'
import { limits, measureMarks } from './marks.ts'
import { original } from './corner.ts'
import restrained from './retained.json' with { type: 'json' }
import relieved from './relieve.json' with { type: 'json' }
import { correctionKnot, correction, refoldKnot } from './relieve.ts'
import { ReliefPanel } from './ReliefPanel.tsx'
import gathered from './gather.json' with { type: 'json' }
import loose from './petal.json' with { type: 'json' }
import './body.css'
import './corner.css'
import './petal.css'

const params = new URLSearchParams(location.search)
const kami = params.get('mode') === 'kami'
const pinned = kami || params.get('free') !== '1'
const extend = kami || (pinned && params.get('retained') !== '1')
const updated = kami || (extend && params.get('gather') !== '1')
const report = updated ? relieved : extend ? gathered : pinned ? restrained : loose
export async function read(name: string, hash: string) {
  const r = await fetch('./physics/' + name + '.bin')
  if (!r.ok) throw Error('missing petal data')
  const compressed = await r.arrayBuffer()
  await verifyHash(compressed, hash)
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}
export async function loadPetal() {
  if (
    restrained.hash !== loose.hash ||
    gathered.hash !== loose.hash ||
    gathered.tail !== restrained.tail ||
    relieved.gather !== gathered.gather ||
    relieved.tail !== restrained.tail ||
    relieved.hash !== loose.hash
  )
    throw Error('different lift histories')
  const [data, tail, settle, relief] = await Promise.all([
    read('petal', loose.hash),
    pinned ? read('retained', restrained.tail) : null,
    extend ? read('gather', gathered.gather) : undefined,
    updated ? read('relieve', relieved.relief) : undefined,
  ])
  const path = decodePetal(tail ? retained(data, tail) : data, settle, relief)
  if (
    path.count !== report.count ||
    (extend && path.held !== gathered.held) ||
    path.flap !== report.flap ||
    path.open !== report.open ||
    report.resolution !== (updated ? reliefResolution : resolution) ||
    (updated && path.fork !== relieved.fork)
  )
    throw Error('unexpected petal data')
  return path
}
const fmt = (x: number) => x.toFixed(2)
const percent = (x: number) => ((1 - x) * 100).toFixed(3) + '%'
export function PetalView({ path }: { path: Petal }) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof petalScene> | null>(null)
  const [k, jump] = useState(
    new URLSearchParams(location.search).get('start') === '1' ? 0 : path.count,
  )
  const [playing, play] = useState(false),
    [trace, draw] = useState(true)
  const stats = readings(path, k)
  const error = residuals(path, k)
  const state = path.at(k / path.count)
  const pair = measureMarks('wing', (a, b) => state.frame(original('wing', a, b)))
  const second = extend && k >= path.held
  const proof = useMemo(
    () =>
      second && updated
        ? correction(path)
        : compression(path, 1e-4, second ? gatherKnot : witnessKnot),
    [path, second],
  )
  const angle =
    k <= path.flap
      ? '两侧预折'
      : k <= path.tip
        ? '顶部预折'
        : k < path.open
          ? '原路展开'
          : k < report.top
            ? '提起前页'
            : k > path.held
              ? updated && k > refoldKnot
                ? '补折颈侧'
                : updated && k > relieved.fork
                  ? '稳住纸层'
                  : '继续收边'
              : '向内收拢'
  const marks = [
    [0, '收拢后'],
    [path.flap, '折两侧'],
    [path.tip, '折顶部'],
    [path.open, '展开'],
    [report.top, '最高点'],
    [path.count, '收拢止点'],
  ] as const
  const go = (v: number, start = false) => {
    jump(v)
    play(start)
  }
  useEffect(() => {
    const layer = petalScene(host.current!, path)
    view.current = layer
    return () => {
      layer.dispose()
      view.current = null
    }
  }, [path])
  useEffect(() => {
    view.current?.update(k, trace)
  }, [k, trace])
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => jump((i) => Math.min(path.count, i + 1)), 45)
    return () => clearInterval(timer)
  }, [playing, path])
  useEffect(() => {
    if (k >= path.count) play(false)
  }, [k, path])
  const toggle = () => go(k === path.count ? 0 : k, !playing)
  return (
    <main className="body-lab corner petal">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          整纸试折
        </h1>
        <nav>
          <a href="?mode=petal" aria-current="page">
            花瓣折
          </a>
          <a href="?mode=corner&step=17">折喙局部</a>
        </nav>
        <a className="mode" href="?step=8.67">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            <button onClick={() => go(0, true)}>全程重播</button>
            <button onClick={() => go(path.open, true)}>只看提角</button>
          </div>
          <div className="body-tool views-body">
            <button onClick={() => view.current?.reset('orbit')}>斜看</button>
            <button onClick={() => view.current?.reset('side')}>侧看</button>
            <button onClick={() => view.current?.reset('front')}>正面</button>
            <button aria-pressed={trace} onClick={() => draw(!trace)}>
              轨迹
            </button>
          </div>
          <div className="body-controls">
            <small>{angle} · 拖动旋转，滚轮缩放</small>
            <div>
              <button onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button aria-label="上一帧" disabled={!k} onClick={() => go(Math.ceil(k) - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                aria-label="整纸试折进度"
                min={0}
                max={path.count}
                step=".1"
                value={k}
                onChange={(e) => go(+e.target.value)}
              />
              <button
                aria-label="下一帧"
                disabled={k === path.count}
                onClick={() => go(Math.floor(k) + 1)}
              >
                <ChevronRight size={16} />
              </button>
              <span>
                {Number(k.toFixed(1))} / {path.count}
              </span>
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>
            只提起一层了吗？<span>第 9 步</span>
          </h2>
          <p>
            从第 6 步压低前开始，保留整张 150 mm
            方纸。棕点是前翼尖，三个青点是留在下方的纸角。标记可透过纸面看见。
          </p>
          <div className="landmarks">
            {marks.map(([v, label]) => (
              <button key={v} aria-pressed={k === v} onClick={() => go(v)}>
                {label}
              </button>
            ))}
          </div>
          <a className="body-link" href="?mode=kami">
            纸厚增加 1 μm，哪一段会超限？ →
          </a>
          <div className="petal-trials">
            <a href="?mode=petal" aria-current={updated ? 'page' : undefined}>
              稳住纸层
            </a>
            <a href="?mode=petal&gather=1" aria-current={extend && !updated ? 'page' : undefined}>
              继续收边
            </a>
            <a href="?mode=petal&retained=1" aria-current={pinned && !extend ? 'page' : undefined}>
              稳住颈尾
            </a>
            <a href="?mode=petal&free=1" aria-current={pinned ? undefined : 'page'}>
              放松颈尾
            </a>
          </div>
          {extend && (
            <div className="corner-jumps">
              <button onClick={() => go(path.held)}>收边前</button>
              <button
                onClick={() => go(Math.round((updated ? relieved : gathered).best.frame * 10) / 10)}
              >
                折中位置
              </button>
              <button onClick={() => go(path.held, true)}>只看收边</button>
            </div>
          )}
          <div className="petal-legend">
            <span>仿真轨迹</span>
            <span>教程轨迹</span>
            <span>两边中点连线</span>
          </div>
          {updated && (
            <ReliefPanel
              path={path}
              frame={k}
              go={go}
              state={state}
              trace={trace}
              show={() => draw(true)}
            />
          )}
          <h3>纸角相对起点的变化</h3>
          <div className="body-line">
            前翼尖升高<b>{fmt(stats.dz)} mm</b>
          </div>
          <div className="body-line">
            颈尖、尾尖各移动<b>{fmt(stats.neck)} mm</b>
          </div>
          <div className="body-line">
            后翼尖移动<b>{fmt(stats.rear)} mm</b>
          </div>
          <h3>距第 9 步目标</h3>
          <div className="body-line">
            侧边中点距中线<b>{fmt(error.side)} mm</b>
          </div>
          <div className="body-line">
            前翼尖偏差<b>{fmt(error.wing)} mm</b>
          </div>
          <div className="body-line">
            纸心偏差<b>{fmt(error.hub)} mm</b>
          </div>
          <div className="body-note">
            <b>花瓣折仍未合拢</b>
            <p>
              {updated ? (
                <>
                  和旧版折中位置相比，三项偏差里的最大值从 {fmt(relieved.previous.worst)} mm 降到{' '}
                  {fmt(relieved.best.worst)} mm。纸层尚未贴齐。
                </>
              ) : extend ? (
                <>
                  从第 {path.held} 帧继续，翼尖距目标从 {fmt(gathered.residual[0].wing)} mm 缩至{' '}
                  {fmt(gathered.residual[1].wing)} mm，纸心偏差却从 {fmt(gathered.residual[0].hub)}{' '}
                  mm 增至 {fmt(gathered.residual[1].hub)} mm。
                </>
              ) : (
                '预折只完成了部分角度。'
              )}
              整段提角中其余三个纸角最大偏移 {fmt(report.maxDrift)} mm。这里还不能接上第 17 步。
            </p>
          </div>
          {extend && (
            <details className="corner-bound">
              <summary>折中位置怎么算？</summary>
              <p>
                只比较收边这段。翼尖和纸心量三维距离，侧边只量横向偏差。沿轨迹找三项中最大值最小的位置，约在第{' '}
                {(updated ? relieved : gathered).best.frame.toFixed(1)} 帧，仍有{' '}
                {fmt((updated ? relieved : gathered).best.worst)} mm。这个位置只用于比较动作。
              </p>
            </details>
          )}
          <details className="corner-bound">
            <summary>翼尖的两层贴上了吗？</summary>
            <p>
              在原纸上距翼尖 10 mm
              处，沿两个相邻扇区中线取点。若两层完全贴合，纸面法向相反，两点应相距约一个纸厚。
            </p>
            <div className="body-line">
              两点当前距离<b>{fmt(pair.diameter)} mm</b>
            </div>
            <p>
              当前伸缩条件下，两面中至少一面的朝向与理想贴合相差 {fmt(limits('wing').tilt)}°
              或更多。允许折痕处压密后需另算。
            </p>
          </details>
          <h3>
            {second && updated ? '纸面' : '纸背'}的瞬时压缩 · 第{' '}
            {second ? (updated ? correctionKnot : gatherKnot) : witnessKnot} 帧
          </h3>
          <p>厚度按 0.071 mm 计算。直接连接两帧会超出 2% 的试算限值。紫点标出调整位置。</p>
          <div className="body-line">
            未补帧 / 补帧后
            <b>
              {percent(proof.omitted)} / {percent(proof.actual)}
            </b>
          </div>
          <div className="corner-jumps">
            <button onClick={() => go(witnessKnot)}>{extend ? '提角压缩点' : '定位压缩点'}</button>
            {extend && (
              <button onClick={() => go(updated ? correctionKnot : gatherKnot)}>收边压缩点</button>
            )}
            <button onClick={() => go(path.count)}>回到止点</button>
          </div>
          <h3>连续检查的范围</h3>
          <p>
            整张纸的 {path.count}{' '}
            段运动通过全厚度伸缩和防穿透检查。纸面、纸背和侧边另做网格碰撞检查。未标定纸张的压痕、摩擦和回弹。
          </p>
          <div className="corner-links">
            <a href="?mode=prefold&step=6">回看收拢</a>
            <a href="?mode=corner&step=9">对照两块纸角</a>
            <a href="?mode=sequence&cut=1">看第 17 步压紧</a>
          </div>
        </div>
      </div>
    </main>
  )
}
