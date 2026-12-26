import { useMemo, useRef, useState } from 'react'
import { X, ArrowUpRight } from 'lucide-react'
import { probe, section, arcPoint } from './section.ts'
import type { Lesson } from '../lesson.ts'
import report from './report.json' with { type: 'json' }

export function SectionView({
  lesson,
  step,
  jump,
}: {
  lesson: Lesson
  step: number
  jump: (n: number) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [r, setR] = useState(0.355)
  const witness = useMemo(() => probe(lesson, step), [lesson, step])
  if (!witness) return null
  const { worst, stack, x, y, short } = witness
  const cut = section(lesson, lesson.simulate(step), witness)
  if (!cut) return null
  const { theta, run, i, j } = cut
  const h = report.thicknessMm / 2
  const s = (r * theta) / 2
  const length = Math.max(1, 1.2 * s)
  function line(offset: number) {
    return Array.from({ length: 201 }, (_, k) => {
      const [x, y] = arcPoint((k / 100 - 1) * length, theta, r, offset)
      return [x, y].join(',')
    }).join(' ')
  }
  const bound = 2 * length
  return (
    <>
      <button
        className="inspect-cut"
        onClick={() => {
          jump(step)
          modal.current?.showModal()
        }}
      >
        步末截面不足 · {worst.delta.toFixed(4)} mm <ArrowUpRight size={14} />
      </button>
      <dialog className="cut" ref={modal} aria-label="折边截面检查">
        <div className="top">
          <h2>第 {step} 步 · 折边截面</h2>
          <button aria-label="关闭截面" onClick={() => modal.current?.close()}>
            <X />
          </button>
        </div>
        <h3>纸层沿视线的间距</h3>
        <div>
          从正面沿 −Z 穿过 ({x}, {y}) mm，遇到 {stack.length} 层。{short.length}{' '}
          个相邻间距小于纸厚。
        </div>
        <div className="gaps">
          {stack.map((layer, k) => (
            <span
              key={layer.index}
              className={short.some((a) => a.a === layer || a.b === layer) ? 'narrow' : ''}
              title={'面 ' + layer.index + ' · Z ' + layer.z.toFixed(4) + ' mm'}
            >
              {k + 1}
            </span>
          ))}
        </div>
        <div>
          最窄的两层共用折边 {i}–{j}，中面间距{' '}
          <strong className="over">{worst.delta.toFixed(4)} mm</strong>
          。尖折模型在此无法容纳整张纸厚。
        </div>
        <h3>把这条折边单独弯成圆弧</h3>
        <div>
          取当前折角 {((theta * 180) / Math.PI).toFixed(1)}
          °，保持中面弧长不变。虚线是中面，两侧实线相距 {report.thicknessMm} mm。
        </div>
        <svg
          viewBox={[-0.12 * length, -length * 1.12, bound, length * 2.24].join(' ')}
          aria-label="单折边圆柱弯曲截面"
        >
          {[-h, 0, h].map((o) => (
            <polyline
              key={o}
              points={line(o)}
              fill="none"
              stroke={o ? '#c4311b' : '#2d2431'}
              strokeWidth={o ? 1.6 : 1}
              strokeDasharray={o ? undefined : '4 3'}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <label>
          中面半径 <b>{r.toFixed(3)} mm</b>
          <input
            type="range"
            min=".071"
            max="1.775"
            step=".001"
            value={r}
            onChange={(e) => setR(+e.target.value)}
          />
        </label>
        <div>
          每侧需 {s.toFixed(3)} mm，局部可用 {run.toFixed(3)} mm。
          <b className={s > run ? 'over' : ''}>{s > run ? '需要跨面弯曲' : '局部长度够用'}</b>
        </div>
        <div>
          假设截面不压溃，外纤维伸长约{' '}
          <b className={h / r > report.warn ? 'over' : ''}>{((h / r) * 100).toFixed(2)}%</b>。
        </div>
        <small>独立截面试算，未接回整张纸。纸纤维会发生塑性变形和压溃，真实折痕需实测。</small>
      </dialog>
    </>
  )
}
