import refined from './stack.json' with { type: 'json' }
import dense from './stackFine.json' with { type: 'json' }
import fine from './laminateFine.json' with { type: 'json' }
import history from './laminate.json' with { type: 'json' }
const scale = (ratio: number) => (Math.abs(1 - ratio) * 100).toFixed(1) + '%'
const y = (n: number) => 62 - (n - 1) * 79
const x = (i: number) => 36 + (i * 274) / (history.length - 1)
const paths = [history.map((v) => v.stats[0]), history.map((v) => v.stats[1]), refined].map(
  (data) =>
    ['high', 'low'].map((key) =>
      data
        .map((row, frame) =>
          [x(frame).toFixed(2), y(key === 'high' ? row.high : row.low).toFixed(2)].join(','),
        )
        .join(' '),
    ),
)
export function LayerStudy({
  frame,
  jump,
  detailed,
}: {
  frame: number
  detailed: boolean
  jump: (i: number) => void
}) {
  const extra = detailed
    ? dense.find((x) => x.frame === frame)
    : fine.find((x) => x.frame === frame)?.stats[1]
  const row = refined[frame]
  const stats = detailed ? [history[frame].stats[1], row] : history[frame].stats
  const offset = detailed ? row.jump : history[frame].jump
  return (
    <section className="root-history">
      <h3>
        纸内部的局部变形<span>第 {frame} 帧</span>
      </h3>
      <p>
        {detailed
          ? '把 72 μm 分成 15 个计算层，每层 4.8 μm。灰线是三层试算，橙线是细分结果。计算层数不代表纸的实际结构。'
          : '同一张纸，沿厚度分为三层，每层 24 μm。允许两道界面滑动。'}
        截面只显示选中折带的纸点。
      </p>
      <svg
        viewBox="0 0 322 136"
        role="img"
        aria-label={
          detailed
            ? '局部拉伸与压缩峰值。灰线为三层，橙线为十五层。'
            : '各帧局部拉伸与压缩峰值。灰线为原模型，橙线为三层试算'
        }
      >
        {[-0.6, 0, 0.6].map((t) => (
          <g key={t}>
            <path d={`M36 ${y(1 + t)}H310`} stroke="#c9d2ce" />
            <text x={31} y={y(1 + t) + 3.5} textAnchor="end" fontSize="10" fill="#566663">
              {t === 0.6 ? '+' : ''}
              {t * 100}%
            </text>
          </g>
        ))}
        {paths.slice(detailed ? 1 : 0, detailed ? 3 : 2).map((g, i) => (
          <g key={i} stroke={i ? '#bd4a25' : '#839391'} fill="none" strokeWidth="1.6">
            {g.map((points, j) => (
              <polyline key={j} points={points} />
            ))}
          </g>
        ))}
        <path d={`M${x(frame)} 6V120`} stroke="#194c47" strokeDasharray="3 2" />
        {[0, 96, 216, 324, 468].map((i) => (
          <text key={i} textAnchor="middle" fontSize="10" x={x(i)} y="132" fill="#566663">
            {i}
          </text>
        ))}
        {[stats[1].high, stats[1].low].map((v, i) => (
          <circle key={i} cx={x(frame)} cy={y(v)} fill="#bd4a25" r="3" />
        ))}
      </svg>
      <table>
        <thead>
          <tr>
            <th>各帧峰值</th>
            <th>拉伸</th>
            <th>压缩</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((v, i) => (
            <tr key={i} style={{ color: i ? '#ad401f' : '#596865' }}>
              <th>{detailed ? (i ? '15 层' : '3 层') : i ? '三层试算' : '原模型'}</th>
              <td>{scale(v.high)}</td>
              <td>{scale(v.low)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="space-steps">
        <button onClick={() => jump(324)}>预折拉伸峰值</button>
        <button onClick={() => jump(468)}>内翻压缩峰值</button>
      </div>
      <p>
        本帧按 25 个半径检查 {stats[1].n.toLocaleString('zh-CN')} 个位置与单侧极限，
        {stats[1].over.toLocaleString('zh-CN')} 个超过 ±2%。相邻层在参考圆弧上的最大错位为{' '}
        {(offset * 1000).toFixed(1)} μm。
      </p>
      {extra && (
        <p>
          这一帧另查 240 个半径，{detailed ? '15 层' : '三层'}模型的峰值为拉伸 {scale(extra.high)}
          、压缩 {scale(extra.low)}
          。加密结果单列，未混入曲线。
        </p>
      )}
      <div className="body-note">
        变形仍过大。分层和滑移参数未经实纸标定。曲线只反映各帧采样点，不能据此判定纸张能承受这些变形。
      </div>
    </section>
  )
}
