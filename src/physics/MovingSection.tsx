import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import type { Lesson } from '../lesson.ts'
import { fullSection } from './prisms.ts'
import { triangles } from '../models/crane/pattern.ts'
import { traceMark } from './rolling.ts'
import { sectionMap } from './solids.ts'
import { probe, orderMap } from './section.ts'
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
      full: fullSection(world, d),
      order: orderMap(lesson, step)!,
      material,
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
    full,
    order,
    material,
    map,
    oldMap,
  } = snap
  const d = rolling.thicknessMm
  const cell = map.cells[selected]
  const central = cell.closest
  const range = Math.max(d * 2, ...gaps.map((g) => g.delta))
  const ref = (100 * d) / range
  const risk = map.hit > 0 || short.length > 0 || full.maxInset > 0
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
        步末截面 · {full.maxInset ? '全纸有重叠' : '查看纸层'} <ArrowUpRight size={14} />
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
        <h3>整张纸的重叠位置</h3>
        <div className="inset-pair">
          <svg viewBox="-1.44 -1.44 2.88 2.88" role="img" aria-label="原纸上各三角面的重叠范围">
            <g transform="rotate(45) scale(1 -1)">
              {triangles.map(({ ids }, i) => {
                const d = full.faceInset[i],
                  active = full.top && (full.top.i === i || full.top.j === i)
                return (
                  <polygon
                    key={i}
                    points={ids.map((k) => material[k].toArray().join(',')).join(' ')}
                    stroke={active ? '#481b19' : '#fff'}
                    strokeWidth={active ? 0.02 : 0.005}
                    fill={d > 1 ? '#9b1022' : d > 0.2 ? '#e15d31' : '#ddd9d2'}
                  >
                    <title>
                      面 {i} · {d.toFixed(4)} mm
                    </title>
                  </polygon>
                )
              })}
            </g>
          </svg>
          <div>
            从每个三角面的三条边向内量，重叠最远延伸 <b>{full.maxInset.toFixed(4)} mm</b>。
            <div>
              超过 0.2 mm · <b>{full.deep} 对</b>
            </div>
            <div>
              超过 1 mm · <b>{full.wide} 对</b>
            </div>
          </div>
        </div>
        <small>
          图中橙色和深红色分别标出超过 0.2 和 1 mm
          的面。灰色包含较浅的重叠。这里量的是沿纸面的距离，不能当作厚度方向的穿透量。
        </small>
        {full.sample && full.top && (
          <div className="proof">
            <strong>
              重叠示例 · 面 {full.top.i} / {full.top.j}
            </strong>
            两面
            {full.top.shared.length === 1
              ? '只共用一个顶点'
              : full.top.shared.length === 2
                ? '共用一条边'
                : '没有共用顶点'}
            。加厚后，它们包含同一个内部点，这个点离两面的每条侧边都超过{' '}
            {(Math.floor(0.94 * full.top.depth * 1000) / 1000).toFixed(3)} mm。
            <small>
              重叠点 XYZ（mm）{' '}
              {full.sample
                .toArray()
                .map((v) => v.toFixed(4))
                .join('，')}
            </small>
          </div>
        )}
        <h3>纸层顺序</h3>
        <div>
          从正面向后看，{order.complete} 条测线依次穿过
          {step === 9 ? '前片、后片' : '前颈、喙尖前片、喙尖后片、后颈'}。
          {order.wrong ? <b className="over">{order.wrong} 条顺序异常。</b> : '未检出分组倒序。'}
        </div>
        <small>
          共 {order.covered}{' '}
          条测线穿过至少两张中面。只擦过纸层侧面的线不计入层序。折边移动后，同一位置穿过的层数也会改变。层序正确仍可能放不下纸厚。
        </small>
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
