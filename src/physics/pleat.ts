import { arc, pitch } from './rollProfile.ts'
import { kamiGauge } from './kami.ts'

const { PI, cos, sin, abs, min, max } = Math
export const half = kamiGauge / 2,
  radius = 4.08,
  rim = 75 / Math.SQRT2,
  root = 63
export const reach = (PI * radius) / 2
export const rollStart = 25.77,
  outer = 1.98,
  inner = outer - pitch,
  start = 13.19
export const end = start + PI * outer
const shoulder = 0.4
function shape(delta: number, k: number) {
  const one = arc(PI + delta, k, shoulder)
  const two = arc(delta, k, shoulder)
  const c = cos(one.angle),
    s = sin(one.angle)
  const v = one.v + c * two.v + s * two.d,
    u = one.d + s * two.v - c * two.d
  return { one, two, c, s, v, u, length: one.length + two.length }
}
function solve() {
  let lo = 0.7,
    hi = PI / 2
  for (let j = 0; j < 55; j++) {
    const m = (lo + hi) / 2
    if (shape(m, 1).u > pitch) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}
export const extra = solve()
const roll = shape(extra, 1)
export const reverse = rollStart + roll.one.length,
  flat = rollStart + roll.length,
  intercept = flat + rollStart + roll.v
// Coordinates for one flank. V increases away from the centre, U
// points OUT from this side of the central half-turn. Z is paper depth.
type Section = { v: number; u: number; angle: number }
function petal(k: number) {
  const { one, two, c, s, v, u, length } = shape(extra, k)
  return (y: number, z: number): Section => {
    const q = y - rollStart
    if (q <= 0 || k === 0) return { v: y, u: -z, angle: 0 }
    let a: number, V: number, U: number
    if (q < one.length) {
      const b = one.at(q)
      a = b.angle
      V = b.v
      U = b.d
    } else if (q < length) {
      const b = two.at(q - one.length)
      a = one.angle - b.angle
      V = one.v + c * b.v + s * b.d
      U = one.d + s * b.v - c * b.d
    } else {
      a = PI * k
      const x = q - length
      V = v + x * cos(a)
      U = u + x * sin(a)
    }
    return { v: rollStart + V + z * sin(a), u: U - z * cos(a), angle: a }
  }
}
export function narrowing(k: number, lock = false) {
  const theta = PI * k,
    w = PI * inner + pitch * theta
  const t = end - w
  const c = cos(theta),
    s = sin(theta)
  // The two tangencies on the moving packet must remain registered.
  // Fix the material at that end. The free edge feeds from the other end.
  const r = k ? inner / k : Infinity
  function map(y: number, p: Section): Section {
    if (!k) return p
    if ((y >= rollStart && y <= flat) || p.v >= end) {
      if (p.v < end) throw Error('old fold enters narrowing band')
      return {
        v: t + (r + pitch) * s + (p.v - end) * c - p.u * s,
        u: (r + pitch) * 2 * sin(theta / 2) ** 2 + (p.v - end) * s + p.u * c,
        angle: p.angle + theta,
      }
    }
    const high = y >= flat
    const amount = high && !lock ? pitch * theta : 0
    const length = high && !lock ? PI * inner : w
    const q = p.v - amount - t
    if (q <= 0) return { ...p, v: p.v - amount }
    const a = (q * theta) / length
    return {
      v: t + (r + pitch - p.u) * sin(a),
      u: p.u + 2 * (r + pitch - p.u) * sin(a / 2) ** 2,
      angle: p.angle + a,
    }
  }
  return { map, w, t, theta, slip: pitch * theta }
}
export const intervals = [56, 56, 28, 28]
export const stops = intervals.reduce((a, l) => [...a, a[a.length - 1] + l], [0])
export const last = stops[stops.length - 1]
export function pleat(i: number, lock = false) {
  if (!(i >= 0 && i <= last)) throw RangeError('packet time')
  const values = intervals.map((n, j) => min(1, max(0, (i - stops[j]) / n)))
  const [f, g, open, turn] = values
  const center = ((1 - open - turn) * PI) / 2
  const k = center / reach
  const packet = petal(1),
    bend = [narrowing(f, lock), narrowing(g, lock)]
  function at(Y: number, z = 0): Section {
    const y = abs(Y),
      sign = Y < 0 ? -1 : 1,
      j = Y < 0 ? 1 : 0
    const arg = min(reach, y) * k
    const c = cos(arg),
      s = sin(arg)
    const a = y >= reach ? bend[j].map(y, packet(y, z)) : { v: y, u: -z, angle: 0 }
    const tail = a.v - min(reach, y)
    const x = k ? s / k : min(reach, y),
      d = k ? (2 * sin(arg / 2) ** 2) / k : 0
    return {
      v: sign * (x + c * tail + s * a.u),
      u: d + s * tail - c * a.u,
      angle: sign * (arg - a.angle),
    }
  }
  return { at, values, center, bend }
}
export function sectionExtent(x: number) {
  return min(x, 2 * rim - x)
}
export function height(h: number) {
  return radius + h - reach
}
export function origins(h: number) {
  const y1 = start + end - h
  const y = [h, y1, intercept - y1, intercept - pitch * PI - h]
  return y
}
