import { Vector3 } from 'three'
import { alpha, timeOf } from './squareStart.ts'
import { gauge } from './prefold.ts'
import type { Sheet } from './body.ts'

const side = 150,
  root = Math.SQRT2
const axis = new Vector3(1, 0, 0)
function basis(t: number) {
  const p = 1 - t
  return [
    p ** 3 / 6,
    (3 * t ** 3 - 6 * t * t + 4) / 6,
    (3 * p ** 3 - 6 * p * p + 4) / 6,
    t ** 3 / 6,
  ]
}
function db(t: number) {
  const p = 1 - t
  return [(-p * p) / 2, (3 * t * t - 4 * t) / 2, (4 * p - 3 * p * p) / 2, (t * t) / 2]
}
function span(x: number, n: number) {
  if (!(x >= -1e-8 && x <= n + 1e-8)) throw RangeError('outside spline')
  const i = Math.max(0, Math.min(n - 1, Math.floor(x)))
  const u = Math.min(1, Math.max(0, x - i))
  return { i, w: basis(u), d: db(u) }
}
type Span = ReturnType<typeof span>
export function decodeSquare(bytes: ArrayBuffer) {
  const data = new DataView(bytes)
  const cells = data.getUint32(4, true),
    count = data.getUint32(8, true),
    inc = data.getFloat64(12, true)
  const m = cells + 3,
    stride = m * m * 3
  if (
    data.getUint32(0, true) !== 0x31425153 ||
    cells < 4 ||
    cells > 96 ||
    cells % 2 ||
    count < 2 ||
    count > 200 ||
    !(inc > 0 && inc * count < Math.PI / 2) ||
    bytes.byteLength !== 20 + 4 * count * stride
  )
    throw Error('square control file')
  const controls = Array.from({ length: count + 1 }, (_, k) =>
    Float64Array.from({ length: stride }, (_, i) =>
      k === 0 ? 0 : data.getInt32(20 + 4 * ((k - 1) * stride + i), true) / 2 ** 22,
    ),
  )
  const ghost = (i: number, j: number) => controls[i].map((v, k) => 2 * v - controls[j][k])
  const times = [ghost(0, 1), ...controls, ghost(count, count - 1)]
  const end = timeOf(inc * count)
  const width = side / cells
  const rest = Float64Array.from({ length: stride }, (_, k) => {
    const i = Math.floor(k / (3 * m)),
      j = Math.floor(k / 3) % m
    return ((k % 3 === 0 ? i - j : k % 3 === 1 ? i + j - 2 - cells : 0) * width) / root
  })
  function at(t: number) {
    if (!(t >= 5 && t <= end)) throw RangeError('square outside verified span')
    const a = alpha(t)
    const phase = span(a / inc, count)
    const net = rest.slice()
    for (let b = 0; b < 4; b++) {
      const source = times[phase.i + b],
        w = phase.w[b]
      for (let i = 0; i < stride; i++) net[i] += w * source[i]
    }
    // Evaluate the chart and its two partials in the original side
    // coordinates. No finite differences on a render mesh.
    function evaluate(u: Span, v: Span) {
      const center = new Vector3(),
        du = new Vector3(),
        dv = new Vector3()
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const k = 3 * ((u.i + i) * m + (v.i + j))
          const x = net[k],
            y = net[k + 1],
            z = net[k + 2]
          const w = u.w[i] * v.w[j],
            r = (u.d[i] * v.w[j]) / width,
            s = (u.w[i] * v.d[j]) / width
          center.x += w * x
          center.y += w * y
          center.z += w * z
          du.x += r * x
          du.y += r * y
          du.z += r * z
          dv.x += s * x
          dv.y += s * y
          dv.z += s * z
        }
      center.applyAxisAngle(axis, -a)
      du.applyAxisAngle(axis, -a)
      dv.applyAxisAngle(axis, -a)
      const normal = du.clone().cross(dv).normalize()
      return { center, normal, du, dv }
    }
    function frame({ x, y }: Vector3) {
      return evaluate(
        span(cells / 2 + (x + y) / (root * width), cells),
        span(cells / 2 + (y - x) / (root * width), cells),
      )
    }
    function map(u: Vector3) {
      if (!(Math.abs(u.z) <= gauge / 2)) throw RangeError('through thickness')
      const { center, normal } = frame(u)
      return center.addScaledVector(normal, u.z)
    }
    function grid(n: number): Sheet {
      if (!Number.isInteger(n) || n < 2 || n % 2) throw RangeError('even subdivision count')
      const knots = Array.from({ length: n + 1 }, (_, i) => span((i * cells) / n, cells))
      const u: Vector3[] = [],
        x: Vector3[] = [],
        d: Vector3[] = [],
        faces: Sheet['faces'] = []
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const { center, normal } = evaluate(knots[i], knots[j])
          const k = u.length
          u.push(new Vector3(((i - j) * side) / (root * n), ((i + j - n) * side) / (root * n), 0))
          x.push(center)
          d.push(normal.multiplyScalar(gauge / 2))
          if (i && j) {
            const b = k - n - 2
            if ((i + j) % 2) faces.push([b, b + 1, k - 1], [b + 1, k, k - 1])
            else faces.push([b, b + 1, k], [b, k, k - 1])
          }
        }
      return { count: u.length, u, seed: u, faces, x, d }
    }
    return { a, map, frame, grid, index: phase.i }
  }
  return { at, end, count, inc, cells }
}
export type Square = ReturnType<typeof decodeSquare>
export type SquareState = ReturnType<Square['at']>
