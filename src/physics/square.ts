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
export function span(x: number, n: number) {
  if (!(x >= -1e-8 && x <= n + 1e-8)) throw RangeError('outside spline')
  const i = Math.max(0, Math.min(n - 1, Math.floor(x)))
  const u = Math.min(1, Math.max(0, x - i))
  return { i, w: basis(u), d: db(u) }
}
type Span = ReturnType<typeof span>
// SQB2 stores only the x>=0,y>=0 displacement controls. Reflection
// across x=0 swaps i,j. Across y=0 it swaps and reverses both indices.
// The audit and the browser use exactly the same expanded integers.
// SQP2 contains a separate continuation. The first pole duplicates
// the SQB2 end. The header angle stays fixed during the squeeze.
export function expandSquare(bytes: ArrayBuffer, press = false) {
  const data = new DataView(bytes)
  const n = data.getUint32(4, true),
    count = data.getUint32(8, true),
    inc = data.getFloat64(12, true)
  if (
    data.getUint32(0, true) !== (press ? 0x32505153 : 0x32425153) ||
    n < 4 ||
    n > 128 ||
    n % 2 ||
    count < 2 ||
    count > 200 ||
    !(inc > 0 && inc * (press ? 1 : count) < Math.PI / 2)
  )
    throw Error('invalid quadrant')
  const m = n + 3,
    end = m - 1
  const quarter = ((m + 1) / 2) ** 2
  if (data.byteLength !== 20 + 12 * count * quarter) throw Error('quadrant length')
  const out = new ArrayBuffer(20 + 12 * count * m * m)
  const full = new DataView(out)
  new Uint8Array(out, 0, 20).set(new Uint8Array(bytes, 0, 20))
  full.setUint32(0, press ? 0x31505153 : 0x31425153, true)
  let at = 20
  for (let k = 0; k < count; k++) {
    for (let i = end / 2; i < m; i++)
      for (let j = end - i; j <= i; j++) {
        const x = data.getInt32(at, true),
          y = data.getInt32(at + 4, true),
          z = data.getInt32(at + 8, true)
        at += 12
        if (
          (i === j && x !== 0) ||
          (i + j === end && y !== 0) ||
          x === -2147483648 ||
          y === -2147483648
        )
          throw Error('invalid reflection')
        function set(i: number, j: number, a: number, b: number) {
          const pos = 20 + 12 * ((k * m + i) * m + j)
          full.setInt32(pos, a, true)
          full.setInt32(pos + 4, b, true)
          full.setInt32(pos + 8, z, true)
        }
        set(i, j, x, y)
        set(j, i, -x, y)
        set(end - j, end - i, x, -y)
        set(end - i, end - j, -x, -y)
      }
  }
  return out
}

export function decodeSquare(bytes: ArrayBuffer) {
  return spline(bytes, false)
}

export function decodePress(start: ArrayBuffer, bytes: ArrayBuffer) {
  const a = new DataView(start),
    b = new DataView(bytes)
  const n = a.getUint32(4, true)
  const size = 12 * ((n + 4) / 2) ** 2
  if (
    a.getUint32(0, true) !== 0x32425153 ||
    n !== b.getUint32(4, true) ||
    a.getUint32(8, true) * a.getFloat64(12, true) !== b.getFloat64(12, true) ||
    start.byteLength !== 20 + a.getUint32(8, true) * size ||
    bytes.byteLength < 20 + size
  )
    throw Error('press predecessor')
  const first = new Uint8Array(bytes, 20, size)
  if (!new Uint8Array(start, start.byteLength - size).every((v, k) => v === first[k]))
    throw Error('press joint')
  return spline(bytes, true)
}

// A04 uses the original spline, with a symmetric 10 ppm relief on two
// interior temporal poles for the thicker stock. Preserve the exact flat
// and B09 joins. Leave the 71 µm reference and its hash untouched.
export function collapseBytes(bytes: ArrayBuffer) {
  const out = bytes.slice(0),
    view = new DataView(out)
  if (
    view.getUint32(0, true) !== 0x32425153 ||
    view.getUint32(4, true) !== 112 ||
    view.getUint32(8, true) !== 125 ||
    view.getFloat64(12, true) !== 0.0125
  )
    throw Error('A04 input')
  for (const k of [116, 117]) {
    let p = 20 + 12 * (k - 1) * 58 ** 2
    for (let i = 57; i <= 114; i++)
      for (let j = 114 - i; j <= i; j++)
        for (const r of [i - j, i + j - 114, 0]) {
          const before = view.getInt32(p, true)
          view.setInt32(
            p,
            before + Math.round((((r * 150) / (112 * root)) * 2 ** 22 + before) * 1e-5),
            true,
          )
          p += 4
        }
  }
  return out
}

function spline(bytes: ArrayBuffer, press: boolean) {
  const data = new DataView(expandSquare(bytes, press))
  const cells = data.getUint32(4, true),
    count = data.getUint32(8, true),
    inc = data.getFloat64(12, true)
  const m = cells + 3,
    stride = m * m * 3
  if (
    data.getUint32(0, true) !== (press ? 0x31505153 : 0x31425153) ||
    cells < 4 ||
    cells > 128 ||
    cells % 2 ||
    count < 2 ||
    count > 200 ||
    !(inc > 0 && inc * (press ? 1 : count) < Math.PI / 2) ||
    data.byteLength !== 20 + 4 * count * stride
  )
    throw Error('square control file')
  const spans = count - (press ? 1 : 0)
  const controls = Array.from({ length: spans + 1 }, (_, j) => {
    const k = j + (press ? 1 : 0)
    return Float64Array.from({ length: stride }, (_, i) =>
      k === 0 ? 0 : data.getInt32(20 + 4 * ((k - 1) * stride + i), true) / 2 ** 22,
    )
  })
  const ghost = (i: number, j: number) => controls[i].map((v, k) => 2 * v - controls[j][k])
  const times = [ghost(0, 1), ...controls, ghost(spans, spans - 1)]
  const end = press ? 1 : timeOf(inc * count)
  const width = side / cells
  const rest = Float64Array.from({ length: stride }, (_, k) => {
    const i = Math.floor(k / (3 * m)),
      j = Math.floor(k / 3) % m
    return ((k % 3 === 0 ? i - j : k % 3 === 1 ? i + j - 2 - cells : 0) * width) / root
  })
  function at(t: number) {
    if (!(t >= (press ? 0 : 5) && t <= end)) throw RangeError('square outside verified span')
    const a = press ? inc : alpha(t)
    const phase = span(press ? t * spans : a / inc, spans)
    const net = rest.slice()
    for (let b = 0; b < 4; b++) {
      const source = times[phase.i + b],
        w = phase.w[b]
      for (let i = 0; i < stride; i++) net[i] += w * source[i]
    }
    return chartPose(net, cells, a, phase.i)
  }
  return { at, end, count: spans, inc, cells, times }
}
// The petal path already stores its poles in world coordinates.
export function chartPose(
  net: Float64Array,
  cells: number,
  a: number,
  index: number,
  thickness = gauge,
) {
  if (!(thickness > 0 && Number.isFinite(thickness))) throw RangeError('paper thickness')
  const m = cells + 3,
    width = side / cells
  if (net.length !== 3 * m * m) throw Error('inconsistent spline size')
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
    if (!(Math.abs(u.z) <= thickness / 2)) throw RangeError('through thickness')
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
        d.push(normal.multiplyScalar(thickness / 2))
        if (i && j) {
          const b = k - n - 2
          if ((i + j) % 2) faces.push([b, b + 1, k - 1], [b + 1, k, k - 1])
          else faces.push([b, b + 1, k], [b, k, k - 1])
        }
      }
    return { count: u.length, u, seed: u, faces, x, d }
  }
  return { a, map, frame, grid, index, net }
}
export type Square = ReturnType<typeof decodeSquare>
export type SquareState = ReturnType<Square['at']>

// Revisit two specific surface points, including the side of the paper.
// UV are distances from two edges of the original square in mm.
export function skinPair(state: SquareState, uv: number[][], signs?: number[]) {
  const [p, q] = uv.map(([u, v]) => new Vector3((u - v) / root, (u + v - 150) / root, 0))
  const a = state.frame(p),
    b = state.frame(q)
  const delta = b.center.clone().sub(a.center)
  const sides = signs ?? [Math.sign(delta.dot(a.normal)), -Math.sign(delta.dot(b.normal))]
  const left = state.map(p.clone().setZ((sides[0] * gauge) / 2))
  const right = state.map(q.clone().setZ((sides[1] * gauge) / 2))
  return {
    sides,
    left,
    right,
    separation: left.distanceTo(right),
    rest: p.distanceTo(q),
    mid: delta.length(),
  }
}
