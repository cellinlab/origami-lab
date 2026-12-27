import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react'
import { carrier, carrierHash, carrierSlipHash } from './carrier.ts'
import report from './carrierProbe.json' with { type: 'json' }
import type { Reform } from './reform.ts'
import { history } from './warp.ts'
import { trials } from './warpLaw.ts'
import { warpMesh } from './warpMesh.ts'
import { warpScene } from './warpScene.ts'
import { materialLine, middleChord, segment, skinGauges, type Ruler } from './warpProbe.ts'
import { interply, interplyHash, type Slip } from './interply.ts'
import { fieldSize, chordMap, type Span } from './plyMap.ts'
import { opened, finish } from './tuckMesh.ts'
import './ply.css'

export async function loadInterply(read: (name: string, hash: string) => Promise<ArrayBuffer>) {
  const [previous, shape, shift] = await Promise.all([
    read('interply', interplyHash),
    read('carrier', carrierHash),
    read('carrierSlip', carrierSlipHash),
  ])
  return { slip: interply(previous), shape, adjusted: interply(shift, false) }
}

const depths = ['内表面', '中面', '外表面']
const labels = ['原路径', '分层滑动', '调整喙根']
const firstFailures = [0, 1].map((i) =>
  report.map((data) => opened + data.findIndex((row) => row.over[i] > 0)),
)
const firstPeak = { x: 16.3, y: 3.4, dx: 1, dy: 0 }
const nextPeak = { x: 19.9, y: 3.9, dx: 0.6, dy: -0.8 }
const n = fieldSize
type MapData = ReturnType<typeof chordMap>
const f = (v: number) => v.toFixed(4)
function PaperMap({ map, line, select }: { map: MapData; line: Ruler; select: (v: Span) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const img = ctx.createImageData(n, n)
    for (const [k, s] of map.samples.entries()) {
      const d = s?.distance ?? 0
      const rgb = !s
        ? [241, 239, 233]
        : d > 1.06
          ? [170, 29, 57]
          : d > 1.04
            ? [212, 63, 48]
            : d > 1.02
              ? [244, 134, 60]
              : d > 1.01
                ? [151, 201, 185]
                : [212, 231, 222]
      img.data.set([...rgb, 255], 4 * ((k % n) + (n - 1 - Math.floor(k / n)) * n))
    }
    ctx.putImageData(img, 0, 0)
  }, [map])
  const { x, y, dx, dy } = segment(line)
  const X = (v: number) => 10 * (v - 10) + 0.5,
    Y = (v: number) => n - 0.5 - 10 * v
  const a = X(x + dx / 2),
    b = Y(Math.abs(y + dy / 2))
  function pick(i: number, j: number) {
    if (i < 0 || j < 0 || i >= n || j >= n) return
    const sample = map.samples[i + j * n]
    if (sample) select(sample.span)
  }
  return (
    <div className="ply-map">
      <div className="ply-pick">
        <canvas
          tabIndex={0}
          aria-label="原纸终点图，点击选线，方向键每次移动 0.1 mm"
          width={n}
          height={n}
          ref={ref}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            pick(
              Math.floor(((e.clientX - box.left) * n) / box.width),
              n - 1 - Math.floor(((e.clientY - box.top) * n) / box.height),
            )
          }}
          onKeyDown={(e) => {
            const delta: Record<string, [number, number]> = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowUp: [0, 1],
              ArrowDown: [0, -1],
            }
            const v = delta[e.key]
            if (v) {
              e.preventDefault()
              pick(Math.round(a - 0.5) + v[0], Math.round(n - 0.5 - b) + v[1])
            }
          }}
        />
        <svg viewBox={'0 0 ' + n + ' ' + n} aria-hidden="true">
          <path
            stroke="#1f3e3c"
            opacity=".38"
            strokeDasharray="3 2"
            d={'M0 ' + b + 'H201 M' + a + ' 0V201'}
          />
          <circle cx={a} cy={b} r="9" fill="none" stroke="#172c31" strokeWidth="1.5" />
          {[5, 2.5].map((w, i) => (
            <line
              key={w}
              stroke={i ? '#372077' : 'white'}
              strokeWidth={w}
              strokeLinecap="round"
              x1={X(x)}
              y1={Y(Math.abs(y))}
              x2={X(x + dx)}
              y2={Y(Math.abs(y + dy))}
            />
          ))}
        </svg>
      </div>
      <div>
        <strong>点图换测线</strong>
        <p>每点取最多六个方向中读数最长的 1 mm 线。底色固定在内翻终点。</p>
        <span>
          <i />
          超过 1.02 mm
        </span>
        <span>
          <i />
          未超过该值
        </span>
        <small>
          横向 10–30 mm
          <br />
          纵向 0–20 mm
        </small>
      </div>
    </div>
  )
}

export function PlyView({
  flow,
  slip,
  shape,
  adjusted,
}: {
  flow: Reform
  slip: Slip
  shape: ArrayBuffer
  adjusted: Slip
}) {
  const newFlow = useMemo(() => carrier(flow, shape), [flow, shape])
  const lab = useMemo(() => warpMesh(flow, true), [flow])
  const seq = useMemo(
    () => [
      history(trials[1], flow, 'limited'),
      history(trials[1], flow, 'limited', slip),
      history(trials[1], newFlow, 'limited', adjusted),
    ],
    [flow, slip, newFlow, adjusted],
  )
  const [via, split] = useState(true)
  const maps = useMemo(() => seq.map((rows) => chordMap(rows[finish], via)), [seq, via])
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof warpScene> | null>(null)
  const skins = useMemo(() => skinGauges(seq[2][opened]), [seq])
  const [micro] = useState(() => new URLSearchParams(location.search).get('skin') === '1')
  const [line, setLine] = useState<Ruler>(micro ? skins[2] : firstPeak)
  const depth = skins.findIndex((g) => g === line)
  const detail = depth >= 0
  const [which, choose] = useState(2),
    [mode, look] = useState(micro ? 5 : 1)
  const [k, set] = useState(micro ? opened : finish),
    [run, play] = useState(false)
  const map = maps[which],
    stages = seq[which]
  const turn = which === 2 ? newFlow.wrap : flow.wrap
  const current = report[which][k - opened]
  const results = useMemo(() => {
    function measure(stage: (typeof stages)[number], gauge: Ruler) {
      return {
        chord: middleChord(stage, gauge),
        curve: materialLine(stage, gauge),
        fine: run ? null : materialLine(stage, gauge, true, 8192),
      }
    }
    if (detail) return skins.map((g) => measure(stages[k], g))
    return seq.map((rows) => measure(rows[k], line))
  }, [detail, skins, stages, line, k, seq, run])
  const selected = detail ? depth : which
  const { curve, chord } = results[selected]
  const format = detail ? (mm: number) => (mm * 1000).toFixed(2) : f
  const unit = detail ? 'μm' : 'mm'
  const first = useMemo(
    () =>
      stages.findIndex((v, i) => {
        if (i < opened) return false
        const length = materialLine(v, line, true, 128).total
        return length > chord.limit || (detail && length < 0.98 * chord.length)
      }),
    [stages, line, chord.limit, chord.length, detail],
  )
  useEffect(() => {
    const scene = warpScene(host.current!, lab)
    view.current = scene
    return () => {
      view.current = null
      scene.dispose()
    }
  }, [lab])
  useEffect(() => {
    view.current?.update(
      k,
      chord.ends,
      mode,
      undefined,
      undefined,
      curve.points,
      true,
      turn,
      detail && mode === 5
        ? Array.from({ length: 17 }, (_, j) =>
            j % 8 === 0
              ? results[j / 8].curve.points
              : materialLine(stages[k], { ...skins[1], z: skins[0].z * (1 - j / 8) }).points,
          )
        : undefined,
    )
  }, [k, mode, chord, curve, turn, detail, results, stages, skins])
  useEffect(() => {
    if (!run) return
    if (k === finish) {
      play(false)
      return
    }
    const timer = setTimeout(() => set(k + 1), 55)
    return () => clearTimeout(timer)
  }, [k, run])
  function go(v: number) {
    play(false)
    set(v)
  }
  function select(v: Ruler) {
    setLine(v)
    play(false)
    look(5)
  }
  const { x, y, dx, dy } = segment(line)
  const { peak, least } = results[selected].fine ?? curve
  return (
    <main className="body-lab warp ply">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a href="?mode=warp&flow=1&seat=1">合颈</a>
          <a href="?mode=warp&slip=1" aria-current="page">
            内翻
          </a>
          <a href="?mode=warp&space=1">放宽折痕</a>
        </nav>
        <a className="mode" href="?step=17">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <div className="body-stage">
          <div className="body-canvas" ref={host} />
          <div className="body-tool modes">
            {labels.map((v, i) => (
              <button key={v} aria-pressed={i === which} onClick={() => choose(i)}>
                {v}
              </button>
            ))}
          </div>
          <div className="body-tool views-body">
            {(
              [
                ['全景', 0],
                ['近看', 1],
                [detail ? '截面' : '测线', 5],
              ] as const
            ).map(([name, i]) => (
              <button
                key={i}
                aria-pressed={mode === i}
                onClick={() => {
                  look(i)
                  view.current?.aim(i === 5 && detail ? 6 : i)
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="body-controls">
            <small>拖动旋转 · 紫线连两端，橙线跟随{detail ? depths[depth] : '纸张中面'}</small>
            <div>
              <button
                aria-label={run ? '暂停' : '播放'}
                onClick={() => {
                  if (k === finish) set(opened)
                  play(!run)
                }}
              >
                {run ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button disabled={k === opened} aria-label="上一帧" onClick={() => go(k - 1)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                min={opened}
                max={finish}
                value={k}
                aria-label="内翻进度"
                onChange={(e) => go(+e.target.value)}
              />
              <button disabled={k === finish} aria-label="下一帧" onClick={() => go(k + 1)}>
                <ChevronRight size={16} />
              </button>
              {k} / {finish}
            </div>
          </div>
        </div>
        <div role="complementary" className="body-readings">
          <h2>
            内翻时纸够长吗？<span>17 · 72 μm 裁片</span>
          </h2>
          <div className="ply-warning">
            <span>旧折痕超出 ±2% 试算线</span>
            <button
              onClick={() => {
                go(opened)
                view.current?.aim(6)
                select(skins[2])
              }}
            >
              看纸厚 · 408
            </button>
          </div>
          <div className="cut-times carrier-lines">
            {([firstPeak, nextPeak, 'cross', 1, 'rim', 5] as const).map((v, i) => (
              <button key={i} aria-pressed={line === v} onClick={() => select(v)}>
                {['上版最长线', '新版最长线', '复查线', '内侧线', '边缘线', '跨层 5 mm'][i]}
              </button>
            ))}
          </div>
          {detail ? (
            <>
              <div className="cut-times carrier-lines">
                {skins.map((g, i) => (
                  <button key={i} aria-pressed={depth === i} onClick={() => select(g)}>
                    {depths[i]}
                  </button>
                ))}
              </div>
              <div className="body-line">
                <strong>原长 {format(chord.length)} μm</strong>
                <span>{labels[which]} · 同一段纸</span>
              </div>
            </>
          ) : (
            <div className="body-line">
              <strong>原长 {chord.length} mm</strong>
              <span>
                ({x.toFixed(1)}, {y.toFixed(1)}) → ({(x + dx).toFixed(1)}, {(y + dy).toFixed(1)})
              </span>
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th>第 {k} 帧</th>
                <th>端距 {unit}</th>
                <th>沿纸 {unit}</th>
              </tr>
            </thead>
            <tbody>
              {results.map(({ chord: c, curve: v, fine }, i) => (
                <tr key={i} className={selected === i ? 'ply-current' : ''}>
                  <th>{detail ? depths[i] : labels[i]}</th>
                  <td className={c.excess ? 'body-risk' : ''}>{format(c.distance)}</td>
                  <td
                    className={
                      (fine ?? v).total > c.limit || (detail && (fine ?? v).total < c.length * 0.98)
                        ? 'body-risk'
                        : ''
                    }
                  >
                    {format((fine ?? v).total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="body-line">
            <span>分段峰值 · {run ? 128 : 8192} 段</span>
            <strong className={least < 0.98 ? 'body-risk' : ''}>
              压 {(100 * Math.max(0, 1 - least)).toFixed(2)}%
            </strong>
            <strong className={peak > 1.02 ? 'body-risk' : ''}>
              拉 {(100 * Math.max(0, peak - 1)).toFixed(2)}%
            </strong>
          </div>
          <div className="warp-choice ply-jump">
            <button onClick={() => go(opened)}>开缝</button>
            {first < 0 ? (
              <span>{detail ? '128 段总长在范围内' : '128 段总长未超上限'}</span>
            ) : (
              <button onClick={() => go(first)}>
                {detail ? '128 段超范围' : '128 段超上限'} · {first}
              </button>
            )}
            <button onClick={() => go(finish)}>内翻到底</button>
          </div>
          {detail && (
            <p className="ply-explain">
              开缝时，三条等长的线绕过同一道旧折痕。中面半径 42 μm，纸厚 72 μm，内外半径分别为 6 和
              78 μm。中面长度不变，两侧却要压短和拉长约
              86%。细线连接原纸厚度方向的点。点「新版最长线」返回路径对比。
            </p>
          )}
          <h3>
            中面测线 <span>{labels[which]} · 终点</span>
          </h3>
          <div className="warp-choice ply-jump">
            <button aria-pressed={!via} onClick={() => split(false)}>
              只量两端
            </button>
            <button aria-pressed={via} onClick={() => split(true)}>
              加中点量两段
            </button>
            {!detail && (
              <span>
                {via ? '本帧两段' : '本帧端距'}{' '}
                {materialLine(stages[k], line, true, via ? 2 : 1).total.toFixed(4)}
              </span>
            )}
          </div>
          <div className="ply-counts">
            <div>
              <strong>超长测线 · 第 {k} 帧</strong>
              <span>共 {map.count.toLocaleString()} 条</span>
            </div>
            {report.map((data, i) => {
              const count = data[k - opened].over[Number(via)]
              return (
                <button
                  key={i}
                  onClick={() => choose(i)}
                  aria-pressed={which === i}
                  aria-label={labels[i] + '超长 ' + count + ' 条'}
                >
                  <span>{labels[i]}</span>
                  <i>
                    <i style={{ width: (count * 100) / 15000 + '%' }} />
                  </i>
                  <b>{count.toLocaleString()}</b>
                </button>
              )
            })}
          </div>
          <PaperMap map={map} line={line} select={select} />
          <div className="warp-scan">
            <span>
              终点超长 <b className="body-risk">{map.over.toLocaleString()}</b> /{' '}
              {map.count.toLocaleString()}
            </span>
            <button
              onClick={() => {
                select(map.worst.span)
                go(finish)
              }}
            >
              定位最长测线
            </button>
          </div>
          <div className="warp-choice ply-jump">
            <span>全图首次超线</span>
            {firstFailures[Number(via)].map((v, i) => (
              <button
                key={v}
                onClick={() => {
                  choose(i)
                  select(chordMap(seq[i][v], via).worst.span)
                  go(v)
                }}
              >
                {labels[i]} · {v}
              </button>
            ))}
          </div>
          <div className="body-note">
            <b>第 {k} 帧 · 七道旧折痕</b>
            <p>
              三维主伸长比 {current.low.toFixed(3)} 至 {current.high.toFixed(3)}。1
              表示长度不变，低于 1 表示受压，高于 1 表示受拉。
            </p>
            <b>裁片未检出穿透，材料变形仍超限</b>
            <br />
            测线只给纸长下界，分段越细越接近沿纸长度。2%
            是试算值，未标定纸张极限。「调整喙根」改变了弯曲形状和各层滑动。白点跟踪所选的一对原纸位置。三种试算都只覆盖颈部裁片。
          </div>
          <a className="seat-link" href="?mode=warp&ruler=1&flow=1">
            查看七道旧折痕与厚向剪切 →
          </a>
        </div>
      </div>
    </main>
  )
}
