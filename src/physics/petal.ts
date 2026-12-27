import { Vector3 } from 'three'
import { chartPose } from './square.ts'

export const resolution = 160
const cells = 112,
  m = cells + 3,
  width = 3 * m * m,
  stride = (3 * m * (m + 1)) / 2,
  scale = 2 ** 22
// Coordinates in the original sheet. Do not re-select nearest vertices in space.
const mark = (a: number, b: number) =>
  new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)
export const fiducials = [
  mark(0, 0),
  mark(0, 150),
  mark(150, 0),
  mark(150, 150),
  mark(0, 75),
  mark(75, 75),
]
export function decodePetal(data: ArrayBuffer) {
  if (data.byteLength < 16) throw Error('missing petal header')
  const [tag, flap, top, lift] = new Uint32Array(data, 0, 4)
  const tip = flap + top,
    spans = tip + lift
  if (
    tag !== 0x31544550 ||
    !flap ||
    !top ||
    !lift ||
    spans > 1500 ||
    data.byteLength !== 16 + 8 * width + spans * (8 + 4 * stride)
  )
    throw Error('petal dimensions')
  const start = new Float64Array(data, 16, width)
  if (!start.every((v) => Math.abs(v) < 250)) throw Error('initial net')
  const base = new Int32Array(stride)
  let h = 0
  for (let i = 0; i < m; i++)
    for (let j = i; j < m; j++) {
      for (let d = 0; d < 3; d++) {
        const value = start[3 * (m * i + j) + d]
        if (Math.abs(value - (d === 0 ? -1 : 1) * start[3 * (m * j + i) + d]) > 1e-10)
          throw Error('initial symmetry')
        base[h++] = Math.round(value * scale)
      }
    }
  let offset = 16 + 8 * width
  const knots = [base],
    times = [6]
  for (let k = 1; k <= spans; k++) {
    const t = new Float64Array(data, offset, 1)[0]
    const src = k === tip + 1 ? 0 : k - 1
    const prev = knots[src]
    const last = k === flap + 1 ? 7 : k === tip + 1 ? 8 + 1 / 3 : times[k - 1]
    if (!(t > last && t <= (k <= flap ? 7 : k <= tip ? 7.5 : 9))) throw Error('petal timeline')
    const net = new Int32Array(stride),
      delta = new Int32Array(data, offset + 8, stride)
    let h = 0
    for (let i = 0; i < m; i++) {
      if (prev[h] + delta[h] !== 0) throw Error('broken symmetry')
      for (let d = 0; d < 3 * (m - i); d++) {
        const v = prev[h] + delta[h]
        if (Math.abs(v) > 250 * scale) throw Error('petal overflow')
        net[h++] = v
      }
    }
    times.push(t)
    knots.push(net)
    offset += 8 + 4 * stride
  }
  // Replay both trials backwards to the exact initial net. Never connect
  // the last precrease directly to the first moving lift control.
  const order = [
    ...Array.from({ length: tip + 1 }, (_, i) => i),
    ...Array.from({ length: tip }, (_, i) => tip - 1 - i),
    ...Array.from({ length: lift }, (_, i) => tip + 1 + i),
  ]
  const count = order.length - 1,
    open = 2 * tip
  function poles(k: number) {
    if (!Number.isInteger(k) || k < 0 || k > count) throw RangeError('petal knot')
    const id = order[k]
    if (!id) return start.slice()
    const net = knots[id],
      result = new Float64Array(width)
    let h = 0
    for (let i = 0; i < m; i++)
      for (let j = i; j < m; j++) {
        for (let d = 0; d < 3; d++) {
          const v = net[h++] / scale
          result[3 * (m * i + j) + d] = v
          result[3 * (m * j + i) + d] = d === 0 ? -v : v
        }
      }
    return result
  }
  function at(q: number) {
    if (!(q >= 0 && q <= 1)) throw RangeError('outside petal path')
    const t = q * count,
      i = Math.floor(t),
      r = t - i
    const net = poles(i)
    if (r > 0) {
      const next = poles(i + 1)
      for (let j = 0; j < width; j++) net[j] += r * (next[j] - net[j])
    }
    return chartPose(net, cells, 0, i)
  }
  function points(k: number) {
    const state = at(k / count)
    return fiducials.map((u) => state.frame(u).center)
  }
  return { flap, tip, open, count, spans, times, order, poles, at, points }
}
export type Petal = ReturnType<typeof decodePetal>

// Point on the reverse skin where linear interpolation of the two
// original, individually admissible knots over-compressed the material.
export const witnessKnot = 276
export const witnessPoint = mark((1.9375 * 150) / cells, (51.125 * 150) / cells).setZ(-0.0355)
export function compression(path: Petal, step = 1e-4) {
  const a = path.poles(witnessKnot - 1),
    b = path.poles(witnessKnot + 1)
  function stretch(q: Float64Array) {
    const pose = chartPose(q, cells, 0, 0)
    function tangent(d: Vector3) {
      const p = (s: number) => pose.map(witnessPoint.clone().addScaledVector(d, s * step))
      return p(1)
        .sub(p(-1))
        .divideScalar(2 * step)
    }
    const x = tangent(new Vector3(1, 0, 0)),
      y = tangent(new Vector3(0, 1, 0))
    return Math.sqrt(
      (x.lengthSq() + y.lengthSq() - Math.hypot(x.lengthSq() - y.lengthSq(), 2 * x.dot(y))) / 2,
    )
  }
  return {
    before: stretch(a),
    after: stretch(b),
    omitted: stretch(a.map((v, k) => (v + b[k]) / 2)),
    actual: stretch(path.poles(witnessKnot)),
  }
}
export function readings(path: Petal, k: number) {
  const p = path.points(k),
    ref = path.points(path.open)
  const dist = p.map((v, j) => v.distanceTo(ref[j]))
  return {
    dz: p[0].z - ref[0].z,
    travel: dist[0],
    neck: dist[1],
    rear: dist[3],
    side: dist[4],
    peak: p[5].z - ref[5].z,
    other: Math.max(...dist.slice(1, 4)),
  }
}

// Separate trial with stronger retention of the buried corners. Reuse
// the exact common history through the 120th lift proposal.
export function retained(base: ArrayBuffer, tail: ArrayBuffer) {
  if (base.byteLength < 16 || tail.byteLength < 16) throw Error('missing retained header')
  const [tag, flap, top, lift] = new Uint32Array(base, 0, 4)
  const [kind, split, count, cut] = new Uint32Array(tail, 0, 4)
  const size = 8 + 4 * stride,
    head = 16 + 8 * width
  if (
    tag !== 0x31544550 ||
    kind !== 0x31444c48 ||
    split !== flap + top + 144 ||
    cut !== lift ||
    lift <= 144 ||
    count < 1 ||
    count > 1000 ||
    base.byteLength !== head + (flap + top + lift) * size ||
    tail.byteLength !== 16 + count * size
  )
    throw Error('retained branch mismatch')
  const result = new Uint8Array(head + (split + count) * size)
  result.set(new Uint8Array(base, 0, head + split * size))
  result.set(new Uint8Array(tail, 16), head + split * size)
  new Uint32Array(result.buffer, 0, 4)[3] = 144 + count
  return result.buffer
}
