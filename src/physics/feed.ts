// Variable-curvature drive and inverse material chart. All lengths in mm.
// q is a spatial chart coordinate. The particle at q is labelled q - t*d(q).
import report from './feed.json' with { type: 'json' }
import { neck, type Base } from './wrap.ts'
import { gauge } from './prefold.ts'

const { PI, cos, sin, asin, abs, min, hypot, atan2 } = Math
const { width: W, ramp: S, pitch } = report
const core = W / 2 - S
export const support = W / 2 + S
const sector = PI / 16
const sleeve = neck(pitch, true)
export const inner = 3,
  outer = 63
const rows = 100,
  parts = 8
export const cols = 16 * parts + 1
export const knots = 60
export function curvature(b: number) {
  return (PI / W) * Math.min(1, Math.max(0, (support - abs(b)) / (2 * S)))
}
// Four-point Gauss-Legendre on the short entrance ramp. Constant
// curvature and straight tails use exact integrals. Reflect the exit.
const nodes = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526]
const weights = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538]
export function drive(t: number) {
  if (!(t >= 0 && t <= 1)) throw RangeError('drive')
  const k = (t * PI) / W,
    angle = PI * t
  const ca = cos(angle),
    sa = sin(angle)
  function phi(b: number): number {
    if (b > 0) return angle - phi(-b)
    if (b <= -support) return 0
    return b < -core ? (k * (b + support) ** 2) / (4 * S) : k * (b + W / 2)
  }
  function ramp(length: number) {
    let y = -support,
      z = 0
    for (let i = 0; i < 4; i++) {
      const a = (k * (((1 + nodes[i]) * length) / 2) ** 2) / (4 * S)
      y += weights[i] * length * 0.5 * cos(a)
      z += weights[i] * length * 0.5 * sin(a)
    }
    return { y, z }
  }
  const left = ramp(2 * S)
  function negative(b: number) {
    if (b <= -support) return { y: b, z: 0 }
    if (b < -core) return ramp(b + support)
    const mid = k * (S + (b + core) * 0.5)
    const len = k ? (2 * sin((k * (b + core)) / 2)) / k : b + core
    return { y: left.y + len * cos(mid), z: left.z + len * sin(mid) }
  }
  const pivot = negative(0)
  function map({ a, b, z }: Base) {
    if (!t) return { x: a, y: b, z }
    const p = negative(-abs(b))
    if (b > 0) {
      const dy = pivot.y - p.y,
        dz = pivot.z - p.z
      p.y = pivot.y + ca * dy + sa * dz
      p.z = pivot.z + sa * dy - ca * dz
    }
    const w = phi(b)
    return { x: a, y: p.y - z * sin(w), z: p.z + z * cos(w) }
  }
  return { map, phi, angle }
}

type XY = { x: number; y: number }
export function chart() {
  const q: XY[] = []
  for (let i = 0; i <= rows; i++) {
    const r = inner + ((outer - inner) * i) / rows
    const { cuts } = sleeve.ring(r)
    const t = [0]
    for (let j = 0; j < 8; j++) {
      const v = (j / 2) * sector,
        l = cuts[j],
        h = cuts[j + 1]
      for (let k = 1; k <= parts; k++) {
        const s = k / parts
        t.push(j % 2 ? l + (h - l) * s : v + asin((1 - s) * sin(l - v) + s * sin(h - v)))
      }
    }
    for (let j = 1 - t.length; j < t.length; j++) {
      const a = Math.sign(j) * t[abs(j)]
      q.push({ x: r * cos(a), y: r * sin(a) })
    }
  }
  return q
}

export function base(q: XY, z = 0) {
  return sleeve.ring(hypot(q.x, q.y)).at(atan2(q.y, q.x), z)
}

export function field(bytes: ArrayBuffer) {
  const q = chart()
  if (bytes.byteLength !== q.length * 8) throw Error('slip data size')
  const raw = new DataView(bytes)
  const d = q.map((_, j) => ({
    x: raw.getInt32(8 * j, true) / 2 ** 24,
    y: raw.getInt32(8 * j + 4, true) / 2 ** 24,
  }))
  let peak = 0
  const size = (i: number) => hypot(d[i].x, d[i].y)
  for (let i = 1; i < q.length; i++) if (size(i) > size(peak)) peak = i
  if (abs(size(peak) - report.maxShift) > 1e-10) throw Error('slip maximum')
  function label(i: number, t: number) {
    return { x: q[i].x - t * d[i].x, y: q[i].y - t * d[i].y }
  }
  // Bound the entire sweep of each chart cell. All vertices move
  // linearly in label space, so the two endpoint boxes suffice.
  const bins = new Map<number, number[]>()
  const key = (x: number, y: number) => x * 512 + y
  for (let row = 0; row < rows; row++)
    for (let j = 0; j < cols - 1; j++) {
      const i = row * cols + j
      const points = [i, i + 1, i + cols, i + cols + 1].flatMap((k) => [q[k], label(k, 1)])
      const x = points.map((p) => p.x * 2),
        y = points.map((p) => p.y * 2)
      for (let a = Math.floor(Math.min(...x) - 1e-7); a <= Math.max(...x) + 1e-7; a++)
        for (let b = Math.floor(Math.min(...y) - 1e-7); b <= Math.max(...y) + 1e-7; b++) {
          const k = key(a, b)
          const list = bins.get(k)
          if (list) list.push(i)
          else bins.set(k, [i])
        }
    }
  function locate(mark: XY, t: number, to: number) {
    if (!(t >= 0 && t <= 1)) throw RangeError('material time')
    if (t === to) return mark
    function inFace(i: number, j: number, k: number) {
      const p = label(i, t),
        l = label(j, t),
        r = label(k, t)
      const a = l.x - p.x,
        b = l.y - p.y,
        c = r.x - p.x,
        e = r.y - p.y
      const u = mark.x - p.x,
        v = mark.y - p.y,
        det = a * e - b * c
      const s = (u * e - v * c) / det,
        h = (v * a - u * b) / det
      if (Math.min(s, h, 1 - s - h) < -1e-8) return
      const m = label(i, to),
        n = label(j, to),
        o = label(k, to)
      return {
        x: m.x * (1 - s - h) + s * n.x + h * o.x,
        y: m.y * (1 - s - h) + s * n.y + h * o.y,
      }
    }
    const cell = key(Math.floor(mark.x * 2), Math.floor(mark.y * 2))
    for (const a of bins.get(cell) ?? []) {
      const b = a + cols
      const hit = inFace(a, b, a + 1) ?? inFace(b, b + 1, a + 1)
      if (hit) return hit
    }
    // New angular subdivisions of the 63 mm cut may lie in the
    // circular segments outside the original inscribed polygon. Extend
    // by zero only past an actual stationary chord, up to the true rim.
    const r = hypot(mark.x, mark.y)
    if (r > outer - 0.01 && r <= outer + 1e-10 && abs(mark.y) <= mark.x + 1e-10) {
      for (let i = q.length - cols; i < q.length - 1; i++) {
        const a = q[i],
          b = q[i + 1]
        if (a.x * mark.y - a.y * mark.x < -1e-10 || b.x * mark.y - b.y * mark.x > 1e-10) continue
        if (
          size(i) === 0 &&
          size(i + 1) === 0 &&
          (b.x - a.x) * (mark.y - a.y) - (b.y - a.y) * (mark.x - a.x) <= 1e-10
        )
          return mark
      }
    }
    throw Error('point outside slip chart')
  }
  const trace = (mark: XY, t: number) => locate(mark, t, 0)
  const materialAt = (place: XY, t: number) => locate(place, 0, t)
  return { q, d, peak, mark: label(peak, 1), trace, label, materialAt }
}
export type Field = ReturnType<typeof field>

// Eulerian rendering. Subdivide each chart triangle uniformly in the
// developed plane. Connectivity is the same on both faces of the paper.
export function feedMesh() {
  const q = chart(),
    width = cols * 2 - 1
  const points: Base[] = [],
    faces: number[] = [],
    rim: number[] = []
  const pairs: number[][] = []
  const old: boolean[] = []
  function tri(a: number, b: number, c: number) {
    faces.push(a, b, c)
  }
  for (let i = 0; i <= rows * 2; i++)
    for (let j = 0; j < width; j++) {
      const a = Math.floor(i / 2) * cols + Math.floor(j / 2)
      const u = i % 2 && j % 2 ? a + 1 : a,
        v = i % 2 ? a + cols : a + (j % 2)
      pairs.push([u, v])
      const bin = Math.abs(j - (cols - 1))
      old.push(
        Math.floor(bin / (2 * parts)) % 2 === 0 || (bin % (2 * parts) === 0 && bin < cols - 1),
      )
    }
  const half = pairs.length
  for (const skin of [gauge / 2, -gauge / 2])
    for (const [a, b] of pairs) {
      points.push(base({ x: (q[a].x + q[b].x) / 2, y: (q[a].y + q[b].y) / 2 }, skin))
    }
  for (let i = 0; i < rows * 2; i++)
    for (let j = 0; j < width - 1; j++) {
      const a = i * width + j,
        b = a + width
      tri(a, b, a + 1)
      tri(b, b + 1, a + 1)
      tri(a + half, a + 1 + half, b + half)
      tri(b + half, a + 1 + half, b + 1 + half)
    }
  for (let i = width - 1; i > 0; i--) rim.push(i)
  for (let i = 0; i < rows * 2; i++) rim.push(i * width)
  for (let i = 0; i < width - 1; i++) rim.push(half - width + i)
  for (let i = rows * 2; i > 0; i--) rim.push((i + 1) * width - 1)
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length]
    tri(a, b + half, b)
    tri(a, a + half, b + half)
  })
  function frame(k: number) {
    if (!(Number.isInteger(k) && k >= 0 && k <= knots)) throw RangeError('mesh time')
    const { map } = drive(k / knots)
    const data = new Float32Array(3 * points.length)
    points.forEach((p, i) => {
      const { x, y, z } = map(p)
      data[i * 3] = x
      data[i * 3 + 1] = y
      data[i * 3 + 2] = z
    })
    return data
  }
  return { points, faces, half, frame, pairs, old }
}

export function witness(data: Field, t: number) {
  const map = drive(t).map
  const particle = data.trace(data.mark, t)
  const fixed = map(base(data.mark)),
    moved = map(base(particle))
  return { fixed, moved, distance: hypot(fixed.x - moved.x, fixed.y - moved.y, fixed.z - moved.z) }
}

// Axial rotation alone cannot establish that the precrease closes flat.
export function spineHeight(t: number) {
  const { map } = drive(t)
  return abs(map(base({ x: inner, y: 0 })).z - map(base({ x: outer, y: 0 })).z)
}

// Boundary of the common footprint in the straight packet frame.
// The same z-lines are carried along by the ambient bend.
export function overlap() {
  const l = Math.max(...sleeve.q.map(([x]) => x))
  const r = Math.max(...sleeve.q.map(([x, y]) => y * sin(sector) - x * cos(sector)))
  const right = (y: number) => (y * sin(sector) - r) / cos(sector)
  const low = 4.6,
    high = 12.72
  const polygon = [
    [l, low],
    [right(low), low],
    [right(high), high],
    [l, high],
  ]
  const area = (high - low) * ((right(low) + right(high)) / 2 - l)
  if (abs(area - report.registeredArea) > 1e-9) throw Error('incorrect layer footprint')
  const stack = [4, 1, 2, 3, 6, 7, 8, 5].map((id, index) => {
    const z = pitch * (3.5 - index)
    const edge = polygon.flatMap(([x, y], i) => {
      const [a, b] = polygon[(i + 1) % polygon.length]
      return Array.from({ length: 48 }, (_, k) =>
        sleeve.base(x + ((a - x) * k) / 48, y + ((b - y) * k) / 48, z),
      )
    })
    return { id, edge }
  })
  return { area, stack }
}
