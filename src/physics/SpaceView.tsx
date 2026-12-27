import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { Vector3 } from 'three'
import { resolved, locate, stack, plies } from './shearStack.ts'
import recorded from './stack.json' with { type: 'json' }
import extra from './stackFine.json' with { type: 'json' }
import { laminated } from './laminate.ts'
import { LayerStudy } from './LayerStudy.tsx'
import sector from './sector.json' with { type: 'json' }
import { trackRoot } from './balance.ts'
import {
  balanceHash,
  balanceSlipHash,
  relaxSlipHash,
  clearance,
  pitch,
  spaceMesh,
  spaced,
  spaceHash,
  spaceSlipHash,
} from './space.ts'
import { interply, type Slip } from './interply.ts'
import type { Reform } from './reform.ts'
import { history } from './warp.ts'
import { trials } from './warpLaw.ts'
import { warpScene } from './warpScene.ts'
import { materialLine, middleChord, skinGauges } from './warpProbe.ts'
import { opened, finish } from './tuckMesh.ts'
import './ply.css'
import './space.css'

export async function loadSpace(
  flow: Reform,
  read: (name: string, hash: string) => Promise<ArrayBuffer>,
) {
  const params = new URLSearchParams(location.search)
  const detailed = params.get('stack') === '1'
  const split = detailed || params.get('laminate') === '1'
  const relaxed = split || params.get('relax') === '1'
  const balanced = relaxed || params.get('balance') === '1'
  const [shape, slip] = await Promise.all([
    balanced ? read('balance', balanceHash) : read('space', spaceHash),
    relaxed
      ? read('relaxSlip', relaxSlipHash)
      : balanced
        ? read('balanceSlip', balanceSlipHash)
        : read('spaceSlip', spaceSlipHash),
  ])
  return {
    detailed,
    split,
    balanced,
    relaxed,
    flow: spaced(flow, shape),
    slip: interply(slip, false),
  }
}

const stops = [
  [0, '平纸'],
  [24, '对折'],
  [48, '预折'],
  [72, '还原'],
  [96, '9 提角'],
  [120, '背面预折'],
  [144, '背面还原'],
  [168, '10 背面'],
  [192, '11 收窄'],
  [216, '12 背面'],
  [240, '15 打开'],
  [264, '16 合颈'],
  [324, '17 预折'],
  [384, '17 展开'],
  [408, '17 开缝'],
  [468, '17 内翻'],
] as const
const depths = ['内表面', '中面', '外表面']
const micro = (mm: number) => (1000 * mm).toFixed(2)
function Arc({ rejected }: { rejected: boolean }) {
  const { arc, angle, gap } = clearance(rejected)
  const y = arc.joint[1]
  // Centre lines with their real 72 µm stroke, looking down the axis.
  const points = Array.from({ length: 401 }, (_, i) => arc.curve(i * 0.001, 0))
  const line = Array.from({ length: 201 }, (_, i) => {
    const a = (Math.PI * i) / 200
    return [pitch * (1 - 0.5 * Math.cos(a)), y - pitch * 0.5 * Math.sin(a)]
  })
  const pt = ([x, y]: number[]) => [x * 1000, -y * 1000].join(',')
  const q = arc.r + 0.036 + gap / 2
  const [cx, cy] = [q * Math.sin(angle) * 1000, (arc.r - q * Math.cos(angle)) * 1000]
  return (
    <div className="space-arc">
      <svg
        viewBox={[cx - 47, cy - 27, 94, 54].join(' ')}
        role="img"
        aria-label={rejected ? '合颈时两层相交' : '合颈时两层分开'}
      >
        <polyline points={points.map(pt).join(' ')} stroke="#649f94" fill="none" strokeWidth={72} />
        <polyline
          points={line.map(pt).join(' ')}
          stroke="#ea9866"
          fill="none"
          strokeWidth={72}
          style={{ mixBlendMode: 'multiply' }}
        />
        <circle
          cx={cx}
          cy={cy}
          r={10}
          stroke={rejected ? '#922d21' : '#004f48'}
          strokeWidth=".65"
          fill="none"
          strokeDasharray="2 1.5"
        />
      </svg>
      <div>
        <small>{rejected ? '改前 · 重叠' : '改后 · 净空'}</small>
        <strong className={rejected ? 'body-risk' : ''}>{micro(Math.abs(gap))} μm</strong>
      </div>
    </div>
  )
}
export function SpaceView({
  flow,
  slip,
  balanced,
  relaxed,
  split,
  detailed,
}: {
  detailed: boolean
  split: boolean
  flow: Reform
  slip: Slip
  balanced: boolean
  relaxed: boolean
}) {
  const lab = useMemo(() => spaceMesh(flow), [flow])
  const [fine, refine] = useState(detailed)
  const [which, focus] = useState<'short' | 'long'>('short')
  const layers = fine ? plies : split ? 3 : 1
  const data = useMemo(() => history(trials[1], flow, 'full', slip), [flow, slip])
  const stages = useMemo(() => {
    return fine ? data.map((s) => resolved(s)) : split ? data.map((s) => laminated(s)) : data
  }, [data, split, fine])
  const local = useMemo(
    () => stages.slice(opened).map((stage) => trackRoot(stage, relaxed)),
    [stages, relaxed],
  )
  const lines = useMemo(() => skinGauges(stages[opened]), [stages])
  const [k, set] = useState(() =>
      new URLSearchParams(location.search).get('step') === '9' ? 96 : balanced ? finish : opened,
    ),
    [depth, choose] = useState(2),
    [mode, look] = useState(detailed ? 0 : 5),
    [playing, play] = useState(false)
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof warpScene> | null>(null)
  const localMap = useMemo(() => (fine ? stack(data[k], plies, 1100) : undefined), [data, k, fine])
  const stage = useMemo(
    () => (localMap ? resolved(data[k], undefined, localMap) : stages[k]),
    [data, k, stages, localMap],
  )
  const dense = extra.find((x) => x.frame === k)
  const sample = dense ?? recorded[k]
  const point = useMemo(
    () => (localMap ? locate(data[k], sample[which], localMap) : undefined),
    [data, k, which, localMap, sample],
  )
  const values = useMemo(
    () =>
      lines.map((line) => ({
        chord: middleChord(stage, line),
        curve: materialLine(stage, line),
        length: materialLine(stage, line, true, 1024).total,
      })),
    [stage, lines],
  )
  const reading = sector[relaxed ? 1 : 0][k - opened]
  const { chord, curve } = values[depth]
  const stop = stops.filter(([i]) => i <= k).at(-1)!
  const at = stops.indexOf(stop)
  const action = k === stop[0] ? stop[1] : stops[at + 1][1]
  const jump = (i: number) => {
    play(false)
    set(i)
  }
  useEffect(() => {
    const rig = warpScene(host.current!, lab, layers)
    view.current = rig
    return () => {
      view.current = null
      rig.dispose()
    }
  }, [lab, layers])
  useEffect(() => {
    const grid =
      mode === 5
        ? localMap
          ? Array.from({ length: plies }, (_, i) => {
              const j = i - localMap.mid
              const fixed = resolved(data[k], j, localMap)
              return [-1, 0, 1].map((side) => {
                const row = i * 3 + side + 1
                const step = (3 * plies - 1) / 2
                if (row % step === 0) return values[row / step].curve.points
                return materialLine(fixed, {
                  ...lines[1],
                  z: (lines[2].z * (2 * j + side)) / plies,
                }).points
              })
            }).flat()
          : split
            ? ([-1, 0, 1] as const).flatMap((j) => {
                const fixed = laminated(stages[k], j)
                return Array.from({ length: 5 }, (_, n) => {
                  const i = 5 * (j + 1) + n
                  if (i % 7 === 0) return values[i / 7].curve.points
                  const z = (lines[2].z * (2 * j + (n - 2) / 2)) / 3
                  return materialLine(fixed, { ...lines[1], z }).points
                })
              })
            : Array.from({ length: 17 }, (_, i) =>
                i % 8 === 0
                  ? values[i / 8].curve.points
                  : materialLine(stages[k], { ...lines[1], z: lines[0].z * (1 - i / 8) }).points,
              )
        : undefined
    view.current?.update(
      k,
      chord.ends,
      mode,
      undefined,
      point ? new Vector3(point.world.x, point.world.y, point.world.z) : undefined,
      mode === 4 ? undefined : curve.points,
      mode !== 4,
      undefined,
      grid,
    )
  }, [mode, k, stages, values, lines, chord, curve, split, localMap, data, point, layers])
  useEffect(() => {
    if (!playing) return
    if (k === finish) {
      play(false)
      return
    }
    const id = window.setTimeout(() => set(k + 1), 55)
    return () => clearTimeout(id)
  }, [k, playing])
  return (
    <main className="body-lab warp ply space">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a href="?mode=warp&slip=1&skin=1">84 μm</a>
          <a aria-current={!balanced ? 'page' : undefined} href="?mode=warp&space=1">
            120 μm
          </a>
          <a
            aria-current={balanced && !relaxed ? 'page' : undefined}
            href="?mode=warp&space=1&balance=1"
          >
            调内翻
          </a>
          <a
            aria-current={relaxed && !split ? 'page' : undefined}
            href="?mode=warp&space=1&relax=1"
          >
            调滑移
          </a>
          <a aria-current={split ? 'page' : undefined} href="?mode=warp&space=1&laminate=1">
            纸内分层
          </a>
        </nav>
        <a className="mode" href={k <= 144 ? '?step=9' : '?step=17'}>
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            {depths.map((name, i) => (
              <button key={i} aria-pressed={depth === i} onClick={() => choose(i)}>
                {name}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            {(
              [
                ['全景', 0],
                ['近看', 1],
                ['截面', 5],
              ] as const
            ).map(([name, i]) => (
              <button
                key={i}
                aria-pressed={mode === i}
                onClick={() => {
                  look(i)
                  view.current?.aim(i === 5 ? 6 : i)
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>
              拖动旋转 · 滚轮缩放 ·{' '}
              {point && mode !== 5
                ? '红点标出本帧' + (which === 'short' ? '压缩' : '拉伸') + '峰值'
                : '橙线跟随' + depths[depth]}
            </small>
            <div>
              <button
                aria-label={playing ? '暂停' : '播放'}
                onClick={() => {
                  if (k === finish) set(0)
                  play(!playing)
                }}
              >
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button disabled={!k} aria-label="上一帧" onClick={() => jump(k - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                min={0}
                max={finish}
                value={k}
                aria-label="折叠进度"
                onChange={(e) => jump(+e.target.value)}
              />
              <button disabled={k === finish} aria-label="下一帧" onClick={() => jump(k + 1)}>
                <ChevronRight size={16} />
              </button>
              {k} / {finish}
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>
            {split
              ? '纸内分层试算'
              : relaxed
                ? '沿折痕调滑移'
                : balanced
                  ? '调整喙根内翻'
                  : '放宽折痕'}
            <span>纸厚 72 μm</span>
          </h2>
          <div className="body-line">
            <span>层距 84 → 120 μm</span>
            <strong>颈部裁片 · {action}</strong>
          </div>
          <div className="warp-steps">
            {stops.map(([i, v]) => (
              <button aria-pressed={k === i} key={i} onClick={() => jump(i)}>
                {v}
              </button>
            ))}
          </div>
          <div className="space-steps">
            <button disabled={!k} onClick={() => jump(stops[at - (k === stop[0] ? 1 : 0)][0])}>
              <ChevronLeft size={14} />
              上一步
            </button>
            <button disabled={k === finish} onClick={() => jump(stops[at + 1][0])}>
              下一步
              <ChevronRight size={14} />
            </button>
          </div>
          {split && (
            <>
              <div className="space-steps resolution">
                <button
                  aria-pressed={!fine}
                  onClick={() => {
                    play(false)
                    refine(false)
                    look(5)
                  }}
                >
                  3 层近似
                </button>
                <button
                  aria-pressed={fine}
                  onClick={() => {
                    play(false)
                    refine(true)
                    look(0)
                  }}
                >
                  15 层细分
                </button>
              </div>
              <LayerStudy
                frame={k}
                detailed={fine}
                jump={(i) => {
                  jump(i)
                  if (fine) {
                    focus(i === 324 ? 'long' : 'short')
                    look(4)
                  }
                }}
              />
              {fine && (
                <section className="point-control">
                  <h3>
                    定位本帧峰值<span>{dense ? '240 个半径' : '25 个半径'}</span>
                  </h3>
                  <div className="space-steps resolution">
                    <button
                      disabled={!sample.long.length}
                      aria-pressed={which === 'long' && mode === 4}
                      onClick={() => {
                        play(false)
                        focus('long')
                        look(4)
                      }}
                    >
                      定位拉伸
                    </button>
                    <button
                      disabled={!sample.short.length}
                      aria-pressed={which === 'short' && mode === 4}
                      onClick={() => {
                        play(false)
                        focus('short')
                        look(4)
                      }}
                    >
                      定位压缩
                    </button>
                  </div>
                  {point ? (
                    <p>
                      红点可透过纸面显示。{which === 'short' ? '压缩' : '拉伸'}{' '}
                      {((which === 'short' ? 1 - sample.low : sample.high - 1) * 100).toFixed(2)}
                      %，原纸坐标 ({point.mark.x.toFixed(3)}, {point.mark.y.toFixed(3)})
                      mm，距中面有符号深度 {(1000 * point.mark.z).toFixed(1)}{' '}
                      μm。层号从负面起算，为第 {point.l + 8} 层。每帧重新寻找峰值。
                    </p>
                  ) : (
                    <p>当前帧没有可定位的峰值。</p>
                  )}
                </section>
              )}
            </>
          )}
          {balanced && (
            <section className="root-history">
              <h3>
                喙根中面<span>第 408 到 468 帧</span>
              </h3>
              {k >= opened ? (
                <>
                  <svg
                    viewBox="0 0 300 86"
                    role="img"
                    aria-label="喙根两处固定纸点的局部伸缩量，虚线表示百分之二"
                  >
                    {[0, 2, 10, 20].map((d) => (
                      <path
                        key={d}
                        d={`M4 ${78 - 3.4 * d}H272`}
                        stroke={d === 2 ? '#695e59' : '#dfdcd6'}
                        strokeDasharray={d === 2 ? '3 3' : ''}
                      />
                    ))}
                    {[2, 10, 20].map((d) => (
                      <text key={d} x={276} y={81 - 3.4 * d} fill="#776d61" fontSize={10}>
                        {d}%
                      </text>
                    ))}
                    {(['pull', 'crush'] as const).map((name, i) => {
                      const color = i ? '#785297' : '#b44122'
                      return (
                        <g key={name} stroke={color}>
                          <polyline
                            fill="none"
                            strokeWidth={1.8}
                            points={local
                              .map((v, t) => [4 + t * 4.45, 78 - 3.4 * v[name]].join(','))
                              .join(' ')}
                          />
                          <circle
                            fill={color}
                            cx={4 + (k - opened) * 4.45}
                            cy={78 - 3.4 * local[k - opened][name]}
                            r={3}
                          />
                        </g>
                      )
                    })}
                    <path d={`M${4 + (k - opened) * 4.45} 3v77`} stroke="#49463d" opacity={0.5} />
                  </svg>
                  <div className="body-line">
                    <b style={{ color: '#b44122' }}>拉伸 {local[k - opened].pull.toFixed(2)}%</b>
                    <b style={{ color: '#785297' }}>压缩 {local[k - opened].crush.toFixed(2)}%</b>
                  </div>
                  <p>
                    跟踪喙根 8 × 6 mm 区域内，末帧拉伸和压缩最大的两个采样点。虚线是 2% 筛查线。
                  </p>
                  <h3>
                    扩大检查范围<span>裁片扇区 · 第 {k} 帧</span>
                  </h3>
                  <div className="body-line">
                    <b>最大拉伸 {((reading.high - 1) * 100).toFixed(2)}%</b>
                    <b>最大压缩 {((1 - reading.low) * 100).toFixed(2)}%</b>
                  </div>
                  <p>
                    沿原纸每隔 0.05 mm 采样。622,623 个点中，{reading.above.toLocaleString('zh-CN')}{' '}
                    个拉伸、{reading.below.toLocaleString('zh-CN')} 个压缩超过 2%。
                  </p>
                  <p>
                    拉伸峰值位于原纸 ({reading.long[0].toFixed(2)}, {reading.long[1].toFixed(2)})
                    mm。
                    <a
                      href={relaxed ? '?mode=warp&space=1&balance=1' : '?mode=warp&space=1&relax=1'}
                    >
                      {relaxed ? '回看调整前' : '查看调整滑移后'}
                    </a>
                  </p>
                </>
              ) : (
                <button onClick={() => jump(opened)}>跳到开缝</button>
              )}
              <div className="body-note">
                <b>裁片未检出穿透，纸面变形仍超限</b>
                {relaxed ? (
                  <p>
                    调整层间滑移后，末帧喙根的局部拉伸从 2.88% 降到 1.90%，压缩峰值从 20.04% 降到
                    16.88%。压缩超限的点多了 671 个。扩大范围后，裁切边附近仍有 4.24% 拉伸。
                  </p>
                ) : (
                  <>
                    <p>
                      内翻时，1 mm 测线经中点量出的超长次数从 2,041 降到 0。末帧换用 2 μm
                      的短测线，喙根最大拉伸从 6.53% 降到 2.88%，仍有 61,508 个采样点压缩超过
                      2%，比原来多 840 个。
                    </p>
                  </>
                )}
              </div>
            </section>
          )}
          <h3>
            旧折痕里的三条线<span>原长 {micro(chord.length)} μm</span>
          </h3>
          <table>
            <thead>
              <tr>
                <th>第 {k} 帧</th>
                <th>沿纸长 μm</th>
                <th>长度变化</th>
              </tr>
            </thead>
            <tbody>
              {values.map(({ chord: c, length }, i) => {
                const e = 100 * (length / c.length - 1)
                return (
                  <tr key={i} className={i === depth ? 'ply-current' : ''}>
                    <th>{depths[i]}</th>
                    <td>{micro(length)}</td>
                    <td className={Math.abs(e) > 2 ? 'body-risk' : ''}>
                      {e >= 0.05 ? '+' : ''}
                      {(Math.abs(e) < 0.05 ? 0 : e).toFixed(1)}%
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="body-note">
            <b>仍超出 ±2% 试算线</b>
            <br />
            {fine
              ? '第 9 步提角时，这条外表面测线拉长 7.8%。同一条线上的局部变形可能更大。'
              : split
                ? '第 9 步提角时，这条外表面测线仍拉长 17.8%。表里是整条线的长度变化，局部变形可能更大。'
                : '第 9 步提角时，这道折痕的外表面就要拉长 60%。放宽前是 85.7%。两次量的是各自的完整折带。'}
          </div>
          <h3>
            合颈处的干涉<span>第 264 帧 · 局部放大</span>
          </h3>
          <div className="space-pair">
            <Arc rejected />
            <Arc rejected={false} />
          </div>
          <p>绿色是中缝，橙色是回折边。缩短反弧后，裁片的 288 段独立运动通过两套连续碰撞检查。</p>
          <p>
            原纸上另取一条 5 mm 中面测线。预折到底时，分成 8192 段后最紧的一小段要拉长{' '}
            {split ? '9.7' : '9.4'}%。
          </p>
          <h3>
            层序检查<span>当前路径</span>
          </h3>
          <p>
            第 9 步在局部窗口由两层叠到三层。第 17 步预折的{split ? ' 61 帧各 301 ' : ' 101 '}
            条线都穿过预期的八层，内翻终点的 {balanced ? '1,681' : '121'}
            条线都穿过预期的十六层。
          </p>
          <p>
            这里只跟踪原纸的 13.82%。位移由程序指定，未验证受力和实际纸张的回弹。
            <a href="?mode=kami&layers=1">查看第 9 步整纸的层序和空隙</a>
          </p>
        </div>
      </div>
    </main>
  )
}
