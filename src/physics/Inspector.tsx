import { useMemo, useState } from 'react'
import type { Lesson } from '../lesson.ts'
import { SectionView } from './SectionView.tsx'
import { makeBends } from './bends.ts'
import { MovingSection } from './MovingSection.tsx'
import rolling from './rolling.json' with { type: 'json' }
import report from './report.json' with { type: 'json' }
import { ChevronDown, ChevronUp } from 'lucide-react'
const pct = (r: number) => (100 * r).toFixed(2) + '%'
const color = (r: number) =>
  r > 0.1 ? '#89112c' : r > report.warn ? '#e53f1d' : r > 0.005 ? '#ffb236' : '#e6e1d7'
export function Inspector({
  lesson,
  t,
  jump,
  heat,
  toggle,
}: {
  lesson: Lesson
  t: number
  jump: (n: number) => void
  heat: boolean
  toggle: () => void
}) {
  const [expanded, setExpanded] = useState(
    () => window.innerWidth > 900 && window.innerHeight > 600,
  )
  const check = useMemo(() => makeBends(lesson, report.thicknessMm), [lesson])
  const points = useMemo(() => lesson.simulate(t), [lesson, t])
  const strain = useMemo(() => lesson.strain!(points, t), [lesson, points, t])
  const bends = useMemo(() => check(points), [check, points])
  const peak = Math.max(...strain)
  const step = Math.ceil(t)
  const row = (lesson.grid ? rolling : report).adjusted[step - 2]
  const material = useMemo(() => lesson.grid?.(t) ?? lesson.material, [lesson, t])
  const triangles = useMemo(
    () =>
      lesson.triangles.map(({ ids }) => ids.map((i) => material[i].toArray().join(',')).join(' ')),
    [lesson, material],
  )
  const over = row && Math.max(row.compressionBound, row.extensionBound) > report.warn
  return (
    <section className="inspector" aria-label="纸厚诊断">
      <button className="summary" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        <span>纸厚 {report.thicknessMm} mm</span>
        <strong className={peak > report.warn ? 'over' : ''}>{pct(peak)}</strong>
        {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      {expanded && (
        <div className="results">
          <div className="scheme" aria-label="折痕模式">
            <a
              aria-current={!lesson.grid ? 'page' : undefined}
              href={'?mode=sheet&step=' + t.toFixed(6)}
            >
              固定折痕
            </a>
            <a
              aria-current={lesson.grid ? 'page' : undefined}
              href={'?mode=rolling&step=' + t.toFixed(6)}
            >
              允许移动
            </a>
          </div>
          {step <= 5 ? (
            <a className="body-link" href={'?mode=prefold&step=' + t.toFixed(6)}>
              检查四次预折的厚度与间隙 →
            </a>
          ) : (
            lesson.grid && (
              <a
                className="body-link"
                href={'?mode=round&step=' + (step >= 13 ? 17 : 9) + '&joint=1'}
              >
                查看第 {step >= 13 ? 17 : 9} 步厚纸轨迹与截面 →
              </a>
            )
          )}
          {(step === 9 || step === 17) && (
            <a className="body-link" href={'?mode=warp&space=1&balance=1&step=' + step}>
              查看 72 μm 裁片与合颈处的碰撞修正 →
            </a>
          )}
          {(step === 9 || step === 17) && (
            <a className="body-link" href={'?mode=kami&step=' + step}>
              对照 71 与 72 μm 的纸面变形 →
            </a>
          )}
          {(step === 9 || step === 17) && (
            <a className="body-link" href={'?mode=sequence&step=' + step}>
              追踪同一纸角的七道回折与斜折 →
            </a>
          )}
          {step === 17 && (
            <a className="body-link" href="?mode=warp&slip=1">
              在原纸上选点，比较内翻前后的纸长 →
            </a>
          )}
          {step === 17 && (
            <a className="body-link" href="?mode=warp&flow=1&seat=1">
              合颈后，八层纸对齐了吗？ →
            </a>
          )}
          {step === 17 && (
            <a className="body-link" href="?mode=warp&ruler=1&flow=1">
              第 17 步内翻时，纸面拉长了多少？ →
            </a>
          )}
          {step === 9 && (
            <a className="body-link" href="?mode=petal">
              整纸收边与颈侧折角 →
            </a>
          )}
          {step === 9 && (
            <a className="body-link" href="?mode=kami&layers=1">
              查看第 9 步整纸收边和四处层序 →
            </a>
          )}
          {step === 9 && (
            <a className="body-link" href="?mode=spine&wide=1">
              比较宽折、窄折和收紧后的纸边 →
            </a>
          )}
          {step === 17 && (
            <a className="body-link" href="?mode=spine">
              看喙尖翻入颈部，核对十六层 →
            </a>
          )}
          <div className="field">
            <svg viewBox="-1.44 -1.44 2.88 2.88" aria-label="原纸各面的主应变绝对值分布">
              <g aria-hidden="true" transform="rotate(45) scale(1 -1)">
                {triangles.map((points, i) => (
                  <polygon
                    key={i}
                    points={points}
                    fill={color(strain[i])}
                    stroke="#fff"
                    strokeWidth=".006"
                  >
                    <title>
                      面 {i} · {pct(strain[i])}
                    </title>
                  </polygon>
                ))}
                {bends.flags.map(([i, j]) => (
                  <line
                    key={i + '-' + j}
                    x1={material[i].x}
                    y1={material[i].y}
                    x2={material[j].x}
                    y2={material[j].y}
                    stroke="#3c29bb"
                    strokeWidth=".048"
                  />
                ))}
              </g>
            </svg>
            <div>
              最大主应变幅值
              <br />
              <b className={peak > report.warn ? 'over' : ''}>{pct(peak)}</b>
              <small>
                面 {strain.indexOf(peak)} · t {t.toFixed(3)}
              </small>
            </div>
          </div>
          <div className="legend">
            <span>0</span>
            <i />
            <span>0.5%</span>
            <i />
            <span>2%</span>
            <i />
            <span>10%</span>
            <i />
          </div>
          {row && (
            <>
              <p>
                非邻接检测{' '}
                <b>
                  {row.hits + row.uncertain + row.hingeUnresolved
                    ? '有风险'
                    : row.intervals + ' 段通过'}
                </b>
              </p>
              {'rimFlags' in row && (
                <p title="沿共边与共顶点向外量 3 mm。只检查这个范围外的相邻面。">
                  邻接面 3 mm 外{' '}
                  <b className={row.rimFlags || row.rimUnknown ? 'over' : ''}>
                    {row.cornerBeyond + row.hingeBeyond
                      ? '间距不足'
                      : row.rimFlags || row.rimUnknown
                        ? '待核对'
                        : '通过'}
                  </b>
                </p>
              )}
              <p title="紫线标出当前帧无法在相邻两面内放下最小折弯圆角的边">
                折边余量{' '}
                <b style={{ color: row.bendFlags ? '#3c29bb' : undefined }}>
                  {row.bendFlags
                    ? bends.flags.length
                      ? '当前 ' + bends.flags.length + ' 处不足'
                      : '本步存在风险'
                    : '中点通过'}
                </b>
              </p>
              <p>
                压缩上界 <b>{pct(row.compressionBound)}</b>
              </p>
              <p>
                伸长上界 <b>{pct(row.extensionBound)}</b>
              </p>
              <p>
                {'maxGridShiftMm' in row ? (
                  <>
                    原纸网格最大偏移 <b>{row.maxGridShiftMm.toFixed(2)} mm</b>
                  </>
                ) : (
                  <>
                    最大偏移 <b>{row.maxDeviationMm.toFixed(2)} mm</b>
                  </>
                )}
              </p>
            </>
          )}
          {lesson.grid ? (
            <MovingSection lesson={lesson} step={step} jump={jump} />
          ) : (
            <SectionView lesson={lesson} step={step} jump={jump} />
          )}
          <div className="options">
            <button aria-pressed={heat} onClick={toggle}>
              {heat ? '恢复纸色' : '映射到纸面'}
            </button>
            {row && (
              <button onClick={() => jump(row.sampleTime)}>
                {row.sampleTime === step - 1 ? '峰值在起点' : '定位峰值帧'}
              </button>
            )}
          </div>
          <small className={over ? 'over' : ''}>
            {over ? '本步超出 2% 筛查线' : '2% 仅为形变筛查线'} · 实物未验证
          </small>
        </div>
      )}
    </section>
  )
}
