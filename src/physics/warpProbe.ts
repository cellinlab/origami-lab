import type { Span } from './plyMap.ts'
import { Vector3 } from 'three'
import { h, apron } from './warpLaw.ts'
import { fieldAt, type Stage, type Point, type Zone } from './warp.ts'
import { returnMarks } from './returnMarks.ts'
const { abs, hypot, sqrt, acos, cos, PI, min, max } = Math

export const marks = returnMarks.map((v, i) => ({ x: v.x, y: v.y, z: i ? h : -h }))
function vector({ x, y, z }: Point) {
  return new Vector3(x, y, z)
}
function eigenvalues(x: Vector3, y: Vector3, z: Vector3) {
  const a = x.lengthSq(),
    b = y.lengthSq(),
    c = z.lengthSq()
  const d = x.dot(y),
    e = x.dot(z),
    f = y.dot(z)
  const v = (a + b + c) / 3
  const A = a - v,
    B = b - v,
    C = c - v
  const w = sqrt((A * A + B * B + C * C + 2 * (d * d + e * e + f * f)) / 6)
  if (w < 1e-14) return { low: sqrt(v), high: sqrt(v) }
  const det = A * B * C + 2 * d * e * f - A * f * f - B * e * e - C * d * d
  const t = acos(min(1, max(-1, det / (2 * w ** 3)))) / 3
  return { low: sqrt(max(0, v + 2 * w * cos(t + (2 * PI) / 3))), high: sqrt(v + 2 * w * cos(t)) }
}
export function strain(map: ReturnType<typeof fieldAt>, p: Point, active = true, eps = 1e-6) {
  const mid = vector(map(p, active))
  function diff(j: keyof Point) {
    const at = (s: number) => vector(map({ ...p, [j]: p[j] + s }, active))
    // Second-order one-sided difference at either external skin.
    if (j === 'z' && abs(p.z) > h - eps) {
      const l = p.z > 0 ? -eps : eps
      return at(l)
        .multiplyScalar(4)
        .sub(at(2 * l))
        .addScaledVector(mid, -3)
        .multiplyScalar(1 / (2 * l))
    }
    return at(eps)
      .sub(at(-eps))
      .multiplyScalar(1 / (2 * eps))
  }
  const x = diff('x'),
    y = diff('y'),
    z = diff('z')
  const n = x.clone().cross(y)
  const det = n.dot(z)
  const a = x.lengthSq(),
    b = y.lengthSq(),
    r = hypot(a - b, 2 * x.dot(y))
  const lo = sqrt((a + b - r) / 2),
    hi = sqrt((a + b + r) / 2)
  const depth = det / n.length()
  const shear = sqrt(max(0, z.lengthSq() - depth * depth))
  return { mid, lo, hi, det, depth, shear, ...eigenvalues(x, y, z) }
}
export function watch(stage: Stage, active: boolean) {
  const map = fieldAt(stage)
  return marks.map((p) => strain(map, p, active))
}

// Complete limiting values in a straight untapered section, including
// both one-sided derivatives at the arc-to-flat tangencies.
export function envelope(b: Zone, u = b.u) {
  let lo = 1,
    hi = 1,
    low = 1,
    high = 1,
    tangent = 0
  for (const s of [-h, h]) {
    for (const arc of [true, false]) {
      const k = arc ? b.angle / b.width : 0
      const slope = arc ? (2 * u) / b.width : -u / apron
      const l = (1 - s * k) / (1 - s * slope)
      const t = abs(l * u)
      const a = (hypot(1 + l, t) + hypot(1 - l, t)) / 2
      lo = min(lo, l)
      hi = max(hi, l)
      low = min(low, l / a)
      high = max(high, a)
      tangent = max(tangent, t)
    }
  }
  return { lo, hi, low, high, tangent }
}

export function markSection(stage: Stage, active: boolean, index: number) {
  const b = stage.zones[5],
    p = marks[index]
  const v = p.x * b.ny - p.y * b.nx,
    mid = b.lo + b.width / 2
  const map = fieldAt(stage)
  const pos = (d: number, z: number, slip = active) =>
    vector(map({ x: v * b.ny + (mid + d) * b.nx, y: -v * b.nx + (mid + d) * b.ny, z }, slip))
  const left = -b.width / 2 - 0.07
  const origin = pos(left, 0)
  const x = pos(left + 0.001, 0)
    .sub(origin)
    .normalize()
  const normal = pos(left, h, false).sub(pos(left, -h, false))
  const y = normal.addScaledVector(x, -normal.dot(x)).normalize()
  const point = (a: Vector3) => {
    const d = a.clone().sub(origin)
    return { x: x.dot(d), y: y.dot(d) }
  }
  const skins = [-h, 0, h].map((z) =>
    Array.from({ length: 221 }, (_, i) => point(pos(-0.18 + (i * 0.36) / 220, z))),
  )
  const fibres = Array.from({ length: 17 }, (_, i) =>
    Array.from({ length: 51 }, (_, j) => point(pos((i - 8) * 0.02, h * (j / 25 - 1)))),
  )
  const dot = point(vector(map(p, active)))
  return { skins, fibres, dot }
}

// Material segments entirely inside the annular sector. Their straight
// chords bound the material length from below even if the interior bends.
export type Gauge = 1 | 5 | 'rim' | 'cross'
export type Ruler = Gauge | (Span & { z?: number })

// The same transverse reference interval on three depths of the sheet.
// At the open handoff this return is a half circle of radius 42 microns.
// Keep the original points after that, even when they leave the arc.
export function skinGauges(stage: Stage) {
  if (stage.frame !== 408) throw RangeError('expected open handoff')
  const b = stage.zones[5]
  const l = 12
  return [-h, 0, h].map((z) => ({
    x: l * b.ny + b.lo * b.nx,
    y: -l * b.nx + b.lo * b.ny,
    dx: b.width * b.nx,
    dy: b.width * b.ny,
    z,
  }))
}
function preset(gauge: Gauge) {
  if (gauge === 'cross') return { x: 15, y: 3.6, length: 1 }
  if (gauge === 'rim') return { x: 21, y: -4, length: 1 }
  return { x: gauge === 5 ? 21 : 20.1, y: gauge === 5 ? -2.5 : -2.9, length: gauge }
}
export function segment(gauge: Ruler) {
  if (typeof gauge === 'object')
    return { ...gauge, z: gauge.z ?? 0, length: Math.hypot(gauge.dx, gauge.dy) }
  const v = preset(gauge)
  return { ...v, dx: 0, dy: v.length, z: 0 }
}
export function middleChord(stage: Stage, gauge: Ruler, active = true) {
  const { x, y, dx, dy, length, z } = segment(gauge)
  const map = fieldAt(stage)
  const ends = [0, 1].map((v) => vector(map({ x: x + dx * v, y: y + dy * v, z }, active)))
  const distance = ends[0].distanceTo(ends[1])
  const limit = length * 1.02
  return { length, ends, distance, limit, excess: Math.max(0, distance - limit) }
}

// Connecting *interior* marks yields a stronger lower bound than the
// endpoint chord. The sum cannot exceed the true material curve length.
export function materialLine(stage: Stage, gauge: Ruler, active = true, parts = 128) {
  if (!Number.isInteger(parts) || parts < 1) throw RangeError('material subdivisions')
  const map = fieldAt(stage)
  const { x, y, dx, dy, length, z } = segment(gauge)
  const points = Array.from({ length: parts + 1 }, (_, i) =>
    vector(map({ x: x + (dx * i) / parts, y: y + (dy * i) / parts, z }, active)),
  )
  let shortest = Infinity
  let total = 0,
    peak = 0
  for (let i = 1; i < points.length; i++) {
    const d = points[i].distanceTo(points[i - 1])
    peak = Math.max(peak, d)
    shortest = Math.min(shortest, d)
    total += d
  }
  return { points, total, peak: (peak * parts) / length, least: (shortest * parts) / length }
}
