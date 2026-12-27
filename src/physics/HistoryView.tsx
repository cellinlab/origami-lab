import { Triangle, Vector3 } from 'three'
import { gauge } from './prefold.ts'
import { rigidPatch } from './panel.ts'
import history from './history.json' with { type: 'json' }
import type { SquareState } from './square.ts'
import type { Step } from './body.ts'

type Patch = (typeof history)[number]
type Props = { step: Step } & (
  | { surface: SquareState; pressBound?: number }
  | { mid: (i: number) => Vector3; locate: (edge: number[]) => void }
)

export function bendAngle(row: Patch, mid: (id: number) => Vector3) {
  const [a, b] = row.faces.map(([i, j, k]) =>
    Triangle.getNormal(mid(i), mid(j), mid(k), new Vector3()),
  )
  return (Math.atan2(a.clone().cross(b).length(), a.dot(b)) * 180) / Math.PI
}

export function HistoryView(props: Props) {
  const { step } = props,
    row = history.find((r) => r.step === step)!
  const early = 'surface' in props
  const mid = early
    ? (i: number) => props.surface.map(new Vector3(...row.xy[row.ids.indexOf(i)]))
    : props.mid
  const angle = bendAngle(row, mid)
  const before = row.turn.at(-1)!
  // End-on view of the two face directions, both rays drawn to a common
  // length. The stroke is a measuring aid, not a cut through the solid.
  const ray = (d: number) =>
    'M-36 0H0L' + 36 * Math.cos((d * Math.PI) / 180) + ' ' + -36 * Math.sin((d * Math.PI) / 180)
  const values = [0, early ? angle : before, early ? row.later[0] : angle]
  const labels = [
    '教程平面',
    early ? '收拢当前' : '收拢终点',
    early ? '第 ' + step + ' 步起点' : '第 ' + step + ' 步当前',
  ]
  return (
    <section className="comparison history">
      <h3>
        同一块纸在哪里弯了
        {!early && (
          <button className="measure-toggle" onClick={() => props.locate(row.edge)}>
            定位这条共边
          </button>
        )}
      </h3>
      <svg
        viewBox="0 0 300 104"
        role="img"
        aria-label={
          '沿同一条共边观察，' + values.map((a, j) => labels[j] + a.toFixed(2) + '度').join('，')
        }
      >
        {values.map((v, j) => (
          <g key={j} transform={'translate(' + (50 + 100 * j) + ' 43)'}>
            <path d="M-40 0H40" stroke="#cdc5b6" strokeDasharray="4 3" />
            <path
              d={ray(v)}
              stroke={['#645c52', '#116662', '#cf311a'][j]}
              fill="none"
              strokeWidth="3.3"
              strokeLinejoin="round"
            />
            <circle r="2.9" fill="#24211e" />
            <text textAnchor="middle" y="24" fontSize="12" fill="#494438">
              {labels[j]}
            </text>
            <text textAnchor="middle" y="45" fontWeight="600" fontSize="14" fill="#24211e">
              {v.toFixed(2)}°
            </text>
          </g>
        ))}
      </svg>
      <p>
        原纸上相距最远的两点只有 {row.diameter.toFixed(3)}{' '}
        mm。四点都在教程同一片平面内，沿共边看，转角应为零。
      </p>
      {early && props.pressBound !== undefined && (
        <p>
          这两个三角形在压合全程的夹角不超过{' '}
          <b>{(Math.ceil(props.pressBound * 100) / 100).toFixed(2)}°</b>
          。与后续独立轨迹之间仍缺连续过渡。
        </p>
      )}
      <details>
        <summary>这道弯最早出现在哪一步？</summary>
        <p>
          从第 5 步末到压合开始前，这片曲面内任意两处的法向夹角都不超过{' '}
          {(Math.ceil(row.smooth * 100) / 100).toFixed(2)}°。第 {step}{' '}
          步单独求解的两片三角形，起点已经转过 {row.later[0].toFixed(2)}°，全程至少{' '}
          {(Math.floor(row.forced * 100) / 100).toFixed(2)}°。
        </p>
        <p>
          两段之间缺少连续厚纸轨迹，暂时无法确定首次异常时刻。图中线条等长，显示四点构成的两个三角形的转向，未按纸厚或纸边长度绘制。
        </p>
      </details>
      {!early && <RepairView row={row} points={row.ids.map(mid)} />}
      <a
        className="measure-toggle"
        href={early ? '?mode=round&step=' + step : '?mode=prefold&step=6&trace=' + step}
      >
        {early ? '查看第 ' + step + ' 步的独立轨迹' : '回到第 6 步追踪这块纸'}
      </a>
    </section>
  )
}

function RepairView({ row, points }: { row: Patch; points: Vector3[] }) {
  const patch = rigidPatch(
    row.xy.map((p) => new Vector3(...p)),
    points,
    row.weights,
  )
  const [first, last] = row.disk.pair
  const a = patch.fitted[first],
    b = patch.fitted[last]
  const origin = a.clone().lerp(b, 0.5)
  const axis = b.clone().sub(a).normalize()
  // Look edge-on at the new plate in material coordinates, at equal
  // scale along and normal to the plate. The red points are projections.
  const scale = 240 / row.diameter
  const project = (v: Vector3) => {
    const q = v.clone().sub(origin)
    return { x: 150 + q.dot(axis) * scale, y: 82 - q.dot(patch.n) * scale }
  }
  const height = gauge * scale
  const movement = (d: number) => d.toFixed(4)
  const bound = Math.max(row.disk.move, row.limit.move)
  return (
    <details>
      <summary>把这四个点放回同一平面</summary>
      <svg
        viewBox="0 0 300 180"
        role="img"
        aria-label="侧看原轨迹中面点与局部平片修正，红点为原位置，绿点为修正位置"
      >
        <rect
          x="30"
          y={82 - height / 2}
          width="240"
          height={height}
          fill="#d2e6de"
          stroke="#247c72"
        />
        <path d="M30 82H270" stroke="#247c72" strokeDasharray="4 3" />
        {points.map((p, i) => {
          const q = project(p),
            r = project(patch.fitted[i])
          return (
            <g key={i}>
              <line x1={q.x} y1={q.y} x2={r.x} y2={r.y} stroke="#615a51" strokeWidth="1.35" />
              <circle cx={q.x} cy={q.y} r="4.3" stroke="white" fill="#cf311a" />
              <circle cx={r.x} cy={r.y} r="4.3" stroke="white" fill="#116662" />
            </g>
          )
        })}
        <g fontSize="13" textAnchor="middle">
          <text x="80" y="169" fill="#b12b17">
            ● 原中面
          </text>
          <text x="215" y="169" fill="#116662">
            ● 局部平片
          </text>
        </g>
      </svg>
      <div className="body-line">
        此刻最大位移<b>{movement(patch.move)} mm</b>
      </div>
      <p>侧投影按同一比例绘制，读数用三维距离。绿色区域厚 {gauge} mm，内部各方向伸长比均为 1。</p>
      <p>
        允许光滑弯曲和 ±2% 伸长变化时，每个时刻仍至少有一点要移动{' '}
        {(Math.floor(bound * 1e4) / 1e4).toFixed(4)} mm。改用整块平片后，四点全程位移都在{' '}
        {(Math.ceil(row.repair.peak * 1e4) / 1e4).toFixed(4)} mm 以内。
      </p>
      <p>
        <b>仅比较这块纸。</b> 周边尚未接合，整纸模型和碰撞读数仍用原轨迹。
      </p>
    </details>
  )
}
