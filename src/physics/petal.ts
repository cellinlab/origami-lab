import { Vector3 } from 'three'
import { chartPose } from './square.ts'

export const resolution = 160,
  reliefResolution = 224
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
export function decodePetal(data: ArrayBuffer, settle?: ArrayBuffer, relief?: ArrayBuffer) {
  if (data.byteLength < 16) throw Error('missing petal header')
  const [tag, flap, top, lift] = new Uint32Array(data, 0, 4)
  const tip = flap + top,
    driven = tip + lift
  if (
    tag !== 0x31544550 ||
    !flap ||
    !top ||
    !lift ||
    driven > 1500 ||
    data.byteLength !== 16 + 8 * width + driven * (8 + 4 * stride)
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
  function append(prev: Int32Array, delta: Int32Array, t: number) {
    const net = new Int32Array(stride)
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
  }
  for (let k = 1; k <= driven; k++) {
    const t = new Float64Array(data, offset, 1)[0]
    const src = k === tip + 1 ? 0 : k - 1
    const prev = knots[src]
    const last = k === flap + 1 ? 7 : k === tip + 1 ? 8 + 1 / 3 : times[k - 1]
    if (!(t > last && t <= (k <= flap ? 7 : k <= tip ? 7.5 : 9))) throw Error('petal timeline')
    append(prev, new Int32Array(data, offset + 8, stride), t)
    offset += 8 + 4 * stride
  }
  // The tutorial holds its final target. Continue from the exact retained
  // control net, including the ghost rows that determine the edge tangents.
  if (settle) {
    if (settle.byteLength < 16) throw Error('missing gather header')
    const [magic, at, n, size] = new Uint32Array(settle, 0, 4)
    if (
      magic !== 0x31485447 ||
      at !== tip + driven ||
      n < 1 ||
      n > 1000 ||
      size !== stride ||
      times[driven] !== 9 ||
      settle.byteLength !== 16 + (n + 1) * stride * 4
    )
      throw Error('gather dimensions')
    if (!new Int32Array(settle, 16, stride).every((v, i) => v === knots[driven][i]))
      throw Error('wrong gather seam')
    for (let j = 1; j <= n; j++)
      append(knots[driven + j - 1], new Int32Array(settle, 16 + 4 * stride * j, stride), 9)
  }
  let fork: number | null = null
  let control: Int32Array | null = null
  if (relief) {
    if (!settle || relief.byteLength < 16) throw Error('missing relief header or parent')
    const [magic, at, n, size] = new Uint32Array(relief, 0, 4)
    if (
      magic !== 0x31534c52 ||
      at !== 400 ||
      size !== stride ||
      n < 1 ||
      n > 1000 ||
      at - tip >= knots.length ||
      at <= tip + driven ||
      relief.byteLength !== 16 + (n + 2) * size * 4
    )
      throw Error('relief dimensions')
    const source = at - tip
    if (!new Int32Array(relief, 16, stride).every((v, i) => v === knots[source][i]))
      throw Error('wrong relief seam')
    fork = at
    knots.length = times.length = source + 1
    // Store the failed correction separately. It is never a playback knot.
    control = new Int32Array(relief, 16 + stride * 4, stride).slice()
    if (!control.every((v) => Math.abs(v) < 250 * scale)) throw Error('control overflow')
    let offset = 0
    for (let i = 0; i < m; i++) {
      if (control[offset] !== 0) throw Error('control symmetry')
      offset += 3 * (m - i)
    }
    for (let i = 0; i < n; i++)
      append(knots[source + i], new Int32Array(relief, 16 + (i + 2) * size * 4, stride), 9)
  }
  const spans = knots.length - 1
  // Replay both trials backwards to the exact initial net. Never connect
  // the last precrease directly to the first moving lift control.
  const order = [
    ...Array.from({ length: tip + 1 }, (_, i) => i),
    ...Array.from({ length: tip }, (_, i) => tip - 1 - i),
    ...Array.from({ length: spans - tip }, (_, i) => tip + 1 + i),
  ]
  const count = order.length - 1,
    open = 2 * tip
  function poles(k: number) {
    if (!Number.isInteger(k) || k < 0 || k > count) throw RangeError('petal knot')
    const id = order[k]
    if (!id) return start.slice()
    return expand(knots[id])
  }
  function expand(net: Int32Array) {
    const result = new Float64Array(width)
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
    const raw = q * count
    // Keep replay knots bit-identical as the continuation gains intervals.
    const t = settle && Math.abs(raw - Math.round(raw)) < 1e-11 ? Math.round(raw) : raw,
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
  const rejected = control ? chartPose(expand(control), cells, 0, -1) : null
  return {
    flap,
    tip,
    open,
    held: tip + driven,
    count,
    spans,
    times,
    order,
    poles,
    at,
    points,
    fork,
    rejected,
  }
}
export type Petal = ReturnType<typeof decodePetal>

// Point on the reverse skin where linear interpolation of the two
// original, individually admissible knots over-compressed the material.
export const witnessKnot = 276
export const witnessPoint = mark((1.9375 * 150) / cells, (51.125 * 150) / cells).setZ(-0.0355)
export const gatherKnot = 414
export const gatherPoint = mark((40 * 150) / (24 * cells), (1175 * 150) / (24 * cells)).setZ(
  -0.0355,
)
export function compression(path: Petal, step = 1e-4, k = witnessKnot) {
  if (k !== witnessKnot && (k !== gatherKnot || path.count === path.held || path.fork !== null))
    throw RangeError('missing compression witness')
  const point = k === gatherKnot ? gatherPoint : witnessPoint
  return surfaceWitness(path, k, point, step)
}
export function surfaceWitness(path: Petal, k: number, point: Vector3, step = 1e-4) {
  const a = path.poles(k - 1),
    b = path.poles(k + 1)
  function stretch(q: Float64Array) {
    const pose = chartPose(q, cells, 0, 0)
    function tangent(d: Vector3) {
      const p = (s: number) => pose.map(point.clone().addScaledVector(d, s * step))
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
    actual: stretch(path.poles(k)),
  }
}
// Compare the wing tip and the paper center in 3D. At the free edge
// measure the lateral error only, i.e. half the opening under mirror symmetry.
function offsets(path: Petal, k: number) {
  const [wing, , , , edge, hub] = path.points(k)
  const ridge = 75 / Math.SQRT2
  return [wing.x, wing.y - (150 - ridge), wing.z, edge.x, hub.x, hub.y - ridge, hub.z]
}
function distances([x, y, z, edge, a, b, c]: number[]) {
  return { wing: Math.hypot(x, y, z), side: Math.abs(edge), hub: Math.hypot(a, b, c) }
}
export function residuals(path: Petal, k: number) {
  return distances(offsets(path, k))
}

export function compromise(path: Petal) {
  if (path.held >= path.count) throw RangeError('no continuation')
  // These material points are on the midsurface. Their coordinates are
  // affine per span. The maximum of their three norms is convex there.
  let a = offsets(path, path.held)
  let best = { frame: path.held, worst: Infinity }
  for (let i = path.held; i < path.count; i++) {
    const b = offsets(path, i + 1)
    function worst(t: number) {
      const x = distances(a.map((u, j) => u + (b[j] - u) * t))
      return Math.max(x.wing, x.side, x.hub)
    }
    let l = 0,
      r = 1
    for (let j = 0; j < 64; j++) {
      const x = (2 * l + r) / 3,
        y = (l + 2 * r) / 3
      if (worst(x) <= worst(y)) r = y
      else l = x
    }
    for (const t of [0, (l + r) / 2, 1]) {
      const v = worst(t)
      if (v < best.worst) best = { frame: i + t, worst: v }
    }
    a = b
  }
  return best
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
