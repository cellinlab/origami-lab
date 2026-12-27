import { returnOnset, traceReturn, spineGauges } from './spineProbe.ts'
import { screen } from './prefold.ts'
import { opened } from './tuckMesh.ts'
import { rootBound } from './tuckSlip.ts'
const pct = (n: number) => (n * 100).toFixed(2) + '%'
const previous = rootBound()
const onset = returnOnset()

// Orthogonal sections normal to the two straight spine directions.
// Both views have the same scale. Place dots at equal material lengths.
function Sections({ step }: { step: number }) {
  const checks = spineGauges(step)
  return (
    <>
      <h3>中缝两侧 · 等比例截线</h3>
      <svg viewBox="0 0 300 152" role="img" aria-label="喙侧与颈侧中面的横截线，标出相等的原纸长度">
        {checks.map(({ width, k }, j) => {
          const at = (u: number) => {
            const x = k ? Math.sin(k * u) / k : u
            const y = k ? (1 - Math.cos(k * u)) / k : 0
            return { x: 150 + 30 * x, y: (j ? 121 : 54) - 30 * y }
          }
          const ink = j ? '#117d72' : '#ce572a'
          return (
            <g key={j} fill={ink}>
              <text x={12} y={j ? 86 : 19} fontSize={13} fontWeight="bold">
                {j ? '颈侧' : '喙侧'}
              </text>
              <text x={150} y={j ? 89 : 20} fontSize={12} textAnchor="middle">
                {width.toFixed(2)} mm
              </text>
              <path d={`M150 ${at(0).y}h${30 * width}`} stroke="#aca39a" strokeDasharray="4 3" />
              <polyline
                points={Array.from({ length: 81 }, (_, i) => {
                  const { x, y } = at(width * (i / 40 - 1))
                  return x + ',' + y
                }).join(' ')}
                stroke={ink}
                strokeWidth="2.2"
                fill="none"
              />
              {Array.from({ length: 9 }, (_, i) => (
                <circle
                  key={i}
                  cx={at(width * (i / 4 - 1)).x}
                  cy={at(width * (i / 4 - 1)).y}
                  r={i === 4 ? 3.4 : 2.5}
                />
              ))}
            </g>
          )
        })}
        <text x={150} y={145} textAnchor="middle" fontSize={12} fill="#6f665f">
          从中缝到一端量长 · 虚线是折前半宽
        </text>
      </svg>
      {checks.map((v, i) => (
        <div className="body-line" key={i}>
          {i ? '颈' : '喙'}侧外表面伸长
          <b>{pct(v.stretch)}</b>
        </div>
      ))}
      <small>
        距交点各 6 mm。两条截线的中面保持原长。原路径的颈侧半宽需从 4.4 mm 拉至至少{' '}
        {previous.length.toFixed(3)} mm。
      </small>
    </>
  )
}

export function SpineReadings({
  frame,
  jump,
  wide = false,
}: {
  frame: number
  wide?: boolean
  jump: (k: number) => void
}) {
  const old = traceReturn(frame)
  return (
    <>
      {frame >= opened && <Sections step={frame - opened} />}
      <h3>旧回折 · 两个表面测点</h3>
      {old ? (
        <>
          <div className="body-line">
            纸背压缩
            <b className={old.compression > screen ? 'body-risk' : ''}>{pct(old.compression)}</b>
          </div>
          <div className="body-line">
            纸面伸长
            <b className={old.extension > screen ? 'body-risk' : ''}>{pct(old.extension)}</b>
          </div>
          <small>
            立体图的两个白点标出同一道折痕上的原纸位置。
            {wide ? '可追溯到第 9 步。' : '点帧号，比较预折和提角时的变化。'}
          </small>
        </>
      ) : (
        <small>宽预折期间纸层可以错动，暂不显示这两个测点。展开后恢复追踪。</small>
      )}
      {wide ? (
        <button className="body-link" onClick={() => jump(96)}>
          追踪白点回到第 9 步 →
        </button>
      ) : (
        <div className="seq-threshold">
          {(['7 预折', '9 提角'] as const).map((label, i) => (
            <div key={label}>
              <span>{label} · 越过 2%</span>
              {[24, 25]
                .map((k) => k + i * 48)
                .map((k) => (
                  <button key={k} aria-pressed={frame === k} onClick={() => jump(k)}>
                    {k}
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
      {frame <= 96 && (
        <small>
          两次动作按帧间直线插值。第 9 步这两个点分别在第 {(72 + onset.back).toFixed(3)} 和{' '}
          {(72 + onset.front).toFixed(3)} 帧越限。读数只代表这块纸角。
        </small>
      )}
    </>
  )
}
