import { useMemo, useRef, useState } from 'react'
import { X, ArrowUpRight } from 'lucide-react'
import { probe, section } from './section.ts'
import { localFit, ribbonPoint } from './ribbon.ts'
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
  const [r, setR] = useState(1.775)
  const witness = useMemo(() => probe(lesson, step), [lesson, step])
  if (!witness) return null
  const { worst, stack, x, y, short } = witness
  const cut = section(lesson, lesson.simulate(step), witness)
  if (!cut) return null
  const { theta, i, j } = cut
  const h = report.thicknessMm / 2
  const band = localFit(witness, theta, r, 2 * h)
  const { start, end, radii, stations, available, maxRadius } = band
  const last = radii.length - 1
  const length = Math.max(0.36, 1.2 * band.required[last])
  function line(radius: number, offset: number) {
    return Array.from({ length: 201 }, (_, k) => {
      const [, x, y] = ribbonPoint(0, (k / 100 - 1) * length, theta, r, radius, offset)
      return [x, y].join(',')
    }).join(' ')
  }
  const fits = r <= maxRadius
  const full = localFit(witness, Math.PI, r, 2 * h)
  const trial = Math.floor(full.maxRadius * 1000) / 1000
  const pos = (u: number) => (100 * u) / band.length + '%'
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
        <h3>{last ? '把内外两层一起弯曲' : '试算单层圆弧'}</h3>
        <div>
          沿用抽查折边的折角 {((theta * 180) / Math.PI).toFixed(1)}°，保持中面弧长。
          {last
            ? '橙色内折，蓝色外包。两层自由滑动，弧长相差 ' + band.slip.toFixed(3) + ' mm。'
            : '虚线是中面，实线是纸张两侧。'}
        </div>
        <svg
          viewBox={[-0.29 * length, -length * 1.12, 2 * length, length * 2.24].join(' ')}
          aria-label="折边弯曲截面"
        >
          {radii.map((radius, k) => (
            <g key={k} stroke={k ? '#186b78' : '#c4311b'}>
              <polygon
                points={line(radius, -h) + ' ' + line(radius, h).split(' ').reverse().join(' ')}
                fill={k ? '#a3d9df' : '#ffbda8'}
                stroke="none"
              />
              {[-h, 0, h].map((o) => (
                <polyline
                  key={o}
                  points={line(radius, o)}
                  fill="none"
                  strokeWidth={o ? 1.35 : 1}
                  strokeDasharray={o ? undefined : '4 3'}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
          ))}
        </svg>
        <label>
          {last ? '内层中面半径' : '中面半径'} <b>{r.toFixed(3)} mm</b>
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
          {last ? '外层' : ''}每侧需 {band.required[last].toFixed(3)}{' '}
          mm。沿原纸量到相邻片区边界，折边中点有 {band.middle[last].toFixed(3)} mm，抽查处有{' '}
          {available[last].toFixed(3)} mm。
        </div>
        <div
          className="strip"
          role="img"
          aria-label="绿色为可容纳弧长区间，黑色为中点，橙色为抽查位置"
        >
          <div style={{ left: pos(start), width: pos(end - start) }} />
          <i style={{ left: '50%' }} />
          {stations.map((u, k) => (
            <i key={k} className="hit" style={{ left: pos(u) }} />
          ))}
        </div>
        <div className="strip-caption">
          <span>
            绿段容得下弧长 · {(end - start).toFixed(2)} / {band.length.toFixed(2)} mm
          </span>
          <span>黑线中点 · 橙线抽查处</span>
        </div>
        <div>
          <b className={fits ? '' : 'over'}>{fits ? '抽查处长度够用' : '抽查处超出片区'}</b>
          {last ? '，这里的内层半径上限约 ' + maxRadius.toFixed(3) + ' mm。' : '。'}
          按纯弯曲计算，最大外纤维伸长约{' '}
          <b className={h / r > report.warn + 1e-12 ? 'over' : ''}>{((h / r) * 100).toFixed(2)}%</b>
          。
        </div>
        {last > 0 && (
          <div className="options">
            <button onClick={() => setR(trial)}>半圈限宽 {trial.toFixed(3)} mm</button>
            <button onClick={() => setR(1.775)}>恢复 2% 筛查半径</button>
          </div>
        )}
        <small>
          局部圆柱试算，尚未接回整张纸。绿段只检查原纸长度，未验证其他纸层、交汇处和压痕塑性。
        </small>
      </dialog>
    </>
  )
}
