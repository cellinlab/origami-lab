import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import type { Lesson } from '../lesson.ts'
import { witness } from './interior.ts'
import { traceMark } from './rolling.ts'
import { sectionMap } from './solids.ts'
import { probe } from './section.ts'
import rolling from './rolling.json' with { type: 'json' }

export function MovingSection({
  lesson,
  step,
  jump,
}: {
  lesson: Lesson
  step: number
  jump: (n: number) => void
}) {
  const [selected, select] = useState(220)
  const modal = useRef<HTMLDialogElement>(null)
  const snap = useMemo(() => {
    if (!lesson.fixed || !lesson.grid) return
    const current = probe(lesson, step)
    const before = probe({ ...lesson, grid: undefined, simulate: lesson.fixed }, step)
    if (!current || !before) return
    const material = lesson.grid(step),
      world = lesson.simulate(step)
    const [a, b] = [before.worst.a, before.worst.b].map((p) => traceMark(p.uv, material, world))
    const { x, y } = current
    const d = rolling.thicknessMm
    return {
      current,
      proof: witness(lesson, step, d),
      before,
      marks: a.distanceTo(b),
      map: sectionMap(world, x, y, d),
      oldMap: sectionMap(lesson.fixed(step), x, y, d),
    }
  }, [lesson, step])
  if (!snap) return null
  const {
    current: { x, y, stack, worst, short, gaps },
    before,
    marks,
    proof,
    map,
    oldMap,
  } = snap
  const d = rolling.thicknessMm
  const cell = map.cells[selected]
  const central = cell.closest
  const range = Math.max(d * 2, ...gaps.map((g) => g.delta))
  const ref = (100 * d) / range
  const risk = map.hit > 0 || short.length > 0 || proof?.overlap
  return (
    <>
      <button
        className={'inspect-cut' + (risk ? '' : ' fits')}
        onClick={() => {
          select(220)
          jump(step)
          modal.current?.showModal()
        }}
      >
        步末截面 · {map.hit ? map.hit + ' 条重叠' : '局部通过'} <ArrowUpRight size={14} />
      </button>
      <dialog className="cut measured" ref={modal} aria-label="纸层间距对照">
        <div className="top">
          <h2>第 {step} 步 · 纸层间距</h2>
          <button aria-label="关闭截面" onClick={() => modal.current?.close()}>
            <X />
          </button>
        </div>
        <h3>按纸厚检查折边周围</h3>
        <div className="section-pair">
          {[oldMap, map].map((m, i) => (
            <figure key={i}>
              <svg viewBox="0 0 21 21" role="img" aria-label={i ? '允许移动' : '固定折痕'}>
                {m.cells.map(({ dx, dy, corner, other, count }, j) => (
                  <rect
                    key={j}
                    onClick={() => select(j)}
                    x={10 + dx}
                    y={10 - dy}
                    width={1}
                    height={1}
                    fill={
                      other ? '#bc3b2c' : corner ? '#ecad52' : count > 1 ? '#b9dbd2' : '#eae9e6'
                    }
                  />
                ))}
                <rect
                  x={10 + cell.dx}
                  y={10 - cell.dy}
                  pointerEvents="none"
                  width={1}
                  height={1}
                  fill="none"
                  stroke="#282221"
                  strokeWidth={0.24}
                />
              </svg>
              <figcaption>
                {i ? '允许移动' : '固定折痕'} · {m.hit} / {m.covered}
              </figcaption>
            </figure>
          ))}
        </div>
        <small>
          每张图覆盖 2 × 2 mm，间隔 0.1
          mm。分母为穿过至少两面的测量线。橙色只在共边处重叠，红色涉及其他面。绿色未见重叠，灰色不足两面。
        </small>
        <div>
          <div className="map-controls">
            <button onClick={() => select(220)}>中心</button>
            <button
              onClick={() =>
                select(
                  map.cells.reduce(
                    (best, c, j) =>
                      (c.closest?.gap ?? Infinity) < (map.cells[best].closest?.gap ?? Infinity)
                        ? j
                        : best,
                    220,
                  ),
                )
              }
            >
              最紧处
            </button>
            <span>点图选择测量线</span>
          </div>
          <div className="map-reading" aria-live="polite">
            ({(x + cell.dx / 10).toFixed(2)}, {(y + cell.dy / 10).toFixed(2)}) mm ·{' '}
            {central ? '面 ' + central.a.index + ' / ' + central.b.index + ' · ' : '不足两面'}
            {central && (
              <>
                {central.gap >= 0 ? '最小净距' : '最大重叠长度'}为{' '}
                <b>{Math.abs(central.gap).toFixed(4)} mm</b>。
              </>
            )}{' '}
          </div>
          沿各面法线向两侧加厚。{map.hit ? '局部仍待修正。' : '这片区域抽样通过。'}{' '}
          尖折处需用连续弯曲的纸面复核。
        </div>
        {proof?.overlap && (
          <div className="proof">
            <strong>
              区域外仍有重叠 · 面 {proof.left} / {proof.right}
            </strong>
            <div>
              原纸上相隔 {proof.materialMm.toFixed(2)} mm。沿第二个面的法线量，折后两面相距{' '}
              {proof.distance.toFixed(4)} mm。加厚后有一点同时落在两个面内部。
            </div>
            <small>
              重叠点 XYZ（mm）{' '}
              {proof.center
                .toArray()
                .map((v) => v.toFixed(3))
                .join('，')}
            </small>
          </div>
        )}
        <h3>中心线上的中面间距</h3>
        <div>
          在 ({x}, {y}) mm 处穿过 {stack.length} 层。最小中面间距从 {before.worst.delta.toFixed(4)}{' '}
          mm 变为 <b className={short.length ? 'over' : ''}>{worst.delta.toFixed(4)} mm</b>。
        </div>
        <div className="gap-head">
          <span>相邻层</span>
          <span>虚线为纸厚 {d} mm</span>
          <span>间距 mm</span>
        </div>
        {gaps.map(({ a, b, delta }, i) => (
          <div
            className={'gap-row' + (delta < d ? ' short' : '')}
            key={i}
            title={'三角面 ' + a.index + ' / ' + b.index}
          >
            <span>
              {i + 1} – {i + 2}
            </span>
            <div>
              <i style={{ width: Math.min(100, (100 * delta) / range) + '%' }} />
              <em style={{ left: ref + '%' }} />
            </div>
            <span>{delta.toFixed(4)}</span>
          </div>
        ))}
        <div>
          {short.length ? (
            <>
              <b className="over">{short.length} 处小于纸厚。</b>
            </>
          ) : (
            '中面间距均达到标称纸厚。斜面沿视线占用的长度可能更大。'
          )}
        </div>
        <h3>跟踪原纸上的同一对点</h3>
        <div>
          在固定折痕模型最窄处做两个标记。允许折痕移动后，它们相距 <b>{marks.toFixed(4)} mm</b>
          。这两个标记可能已离开上面的测量线。
        </div>
        <small>
          图条上限为 {range.toFixed(4)}{' '}
          mm，右侧列出完整数值。层号从前至后排列。两种量法都无法单独证明整张纸无干涉。
        </small>
      </dialog>
    </>
  )
}
