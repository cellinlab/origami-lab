import { returnReading, profile, layerWindows, overAt, rejoin } from './loose.ts'
import { readMarks } from './spineProbe.ts'
import { screen } from './prefold.ts'
const pct = (value: number) => (value * 100).toFixed(2) + '%'
const Risk = ({ value }: { value: number }) => (
  <b className={value > screen ? 'body-risk' : ''}>{pct(value)}</b>
)
function Strip({ at }: { at: ReturnType<typeof returnReading>['at'] }) {
  const [a, b] = profile(at)
  const points = [...a, ...b.reverse()]
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1])
  const cx = (Math.max(...x) + Math.min(...x)) / 2,
    cy = (Math.max(...y) + Math.min(...y)) / 2
  const scale = Math.min(
    246 / (Math.max(...x) - Math.min(...x)),
    80 / (Math.max(...y) - Math.min(...y)),
  )
  return (
    <svg viewBox="0 0 300 132" role="img" aria-label="正面回折的实际横截面，横纵同一比例">
      <polygon
        fill="#20786e"
        points={points
          .map(([u, v]) => 150 + scale * (u - cx) + ',' + (54 - scale * (cy - v)))
          .join(' ')}
      />
      <path d={`M17 110v6h${scale}v-6`} fill="none" stroke="#64574d" />
      <text x={25 + scale} y="119" fontSize="12" fill="#64574d">
        1 mm
      </text>
      <text x={284} textAnchor="end" y="119" fontSize="12" fill="#64574d">
        正面回折 · 等比例
      </text>
    </svg>
  )
}

type Props = { frame: number; compact: boolean; jump: (v: number) => void }
export function LooseReadings({ frame, compact, jump }: Props) {
  const v = returnReading(frame, compact)
  const section = compact ? null : layerWindows(frame)
  const marks = readMarks(v.at)
  return (
    <>
      <div className="body-line">
        中缝表面伸缩
        <Risk value={v.centerStrain} />
      </div>
      <div className="body-line">
        白点处 · 纸背压缩
        <Risk value={marks.compression} />
      </div>
      <div className="body-line">
        白点处 · 纸面伸长
        <Risk value={marks.extension} />
      </div>
      {v.folded && (
        <div className="body-line">
          纸边距中线 · 投影<b>{v.lateral.toFixed(2)} mm</b>
        </div>
      )}
      {section && (
        <div className="body-line">
          黄框 · {section.windows.length} 层最小间隙<b>{section.gap.toFixed(3)} mm</b>
        </div>
      )}
      {frame >= 24 && <Strip at={v.at} />}
      <small>
        {section && '点「侧看」分辨各层的 14 × 4 mm 黄框。'}
        {v.folded ? '紫线量原纸边与中线在折后平面上的投影间距。' : ''}白点与第 17
        步的两个测点对应。仅模拟颈侧纸角。
      </small>
      <div className="seq-threshold">
        {['中缝越过 2%', '白点越过 2%'].map((s, i) => (
          <div key={s}>
            <span>
              {compact ? '宽折 · ' : ''}
              {s}
            </span>
            {[overAt[i] - 1, overAt[i]].map((t) => (
              <button
                key={t}
                aria-label={s + '，第 ' + t + ' 帧'}
                aria-pressed={!compact && frame === t}
                onClick={() => jump(t)}
              >
                {t}
              </button>
            ))}
          </div>
        ))}
      </div>
      <small>
        宽折到第 168 帧通过伸缩试算。按钮显示收紧时首次超限的相邻帧。第 {rejoin}{' '}
        帧接回窄折，再继续到喙尖内翻。
      </small>
    </>
  )
}
