import spaceSeat from './spaceSeat.json' with { type: 'json' }
import coefficients from './seat.json' with { type: 'json' }
import { assembly } from './sequence.ts'
import { project, unbase } from './tuck.ts'
import type { Point } from './warp.ts'
import { drive } from './feed.ts'
const standardOpen = assembly(144).at
const { sin, cos, PI, abs } = Math
export const width = 0.084 * 1.75 * PI
// A signed reverse arc, straight bridge, main arc and tangent.
// The end retains 3.5 pitches of half-spacing and a right angle at
// closure. The three outer returns move as one rigid assembly.
export function bow(step: number, pitch?: number, rejected = false) {
  if (pitch !== undefined && pitch !== 0.12) throw RangeError('unfitted bow pitch')
  const open = pitch ? assembly(144, pitch).at : standardOpen
  const width = (pitch ?? 0.084) * 1.75 * PI
  if (!Number.isInteger(step) || step < 0 || step > 84) throw RangeError('neck frame')
  const t = Math.min(1, step / 24)
  const [a, r, s] = pitch
    ? rejected
      ? [0.854, 0.15, 0.15]
      : [0.638, 0.075, 0.14]
    : [0.547, 0.058, 0.102]
  const bridge = ((pitch ? pitch * 3.5 : 0.294) - r * sin(a) - s * (1 + sin(a))) / cos(a)
  const L = r * a,
    M = bridge + L,
    N = M + s * (PI / 2 + a)
  const stages = [{ d: 0, y: 0, angle: 0 }]
  function arc(i: number, u: number, k: number) {
    const { d, y, angle } = stages[i]
    const b = u * k
    const travel = b === 0 ? u : (2 * sin(b / 2)) / k
    return {
      d: d + travel * cos(angle + b / 2),
      y: y + travel * sin(angle + b / 2),
      angle: angle + b,
    }
  }
  stages.push(arc(0, L, -t / r))
  stages.push(arc(1, bridge, 0))
  stages.push(arc(2, N - M, t / s))
  function curve(u: number, z: number) {
    const c =
      u < L
        ? arc(0, u, -t / r)
        : u < M
          ? arc(1, u - L, 0)
          : u < N
            ? arc(2, u - M, t / s)
            : arc(3, u - N, 0)
    return [c.d + z * sin(c.angle), c.y - z * cos(c.angle)]
  }
  const joint = curve(width, 0)
  const angle = (t * PI) / 2
  const pre = step <= 24 ? null : drive((step - 24) / 60)
  function at(p: Point) {
    const q = open(p.x, p.y, p.z)
    if (!step) return { x: q.a, y: q.b, z: q.z }
    const [u, l, v] = unbase(q.a, q.b, q.z)
    const [d, y] =
      abs(p.y) <= width + 1e-9
        ? curve(abs(p.y), p.z)
        : [
            joint[0] + (abs(u) - width) * cos(angle) + v * sin(angle),
            joint[1] + (abs(u) - width) * sin(angle) - v * cos(angle),
          ]
    const [a, b, z] = project(y, l + (pitch ? 0.6 * t * t * (3 - 2 * t) : 0), Math.sign(p.y) * d)
    return pre ? pre.map({ a, b, z }) : { x: a, y: b, z }
  }
  return { at, joint, L, M, N, curve, r, a }
}
export type Seat = 'bow' | 'limited' | 'full'
export function seatIndex(frame: number) {
  return Math.max(0, Math.min(frame - 240, 408 - frame))
}
// The chart at q carries the original label q + d(q). Distances in mm.
// Cubic cardinal splines in radius. Angular symmetry fixes both cut
// edges in their normal direction. Both circular rims are stationary.
export function materialShift(
  mode: Exclude<Seat, 'bow'>,
  step: number,
  wide = false,
  nets = spaceSeat,
) {
  const [a, b] = wide && mode === 'full' ? nets : coefficients[mode]
  const t = Math.min(1, step / 24),
    w = Math.max(0, (step - 24) / 60)
  const X = a.map((v, i) => (t * ((1 - w) * v + w * b[i])) / 1e8)
  const m = 15
  function label({ x, y, z }: Point) {
    const r = Math.sqrt(x * x + y * y)
    if (r <= 4 || r >= 60) return { x, y, z }
    const c = x / r,
      s = y / r,
      h = 4 * c * s
    const cs = 1 - (h * h) / 2,
      ss = h * (c * c - s * s)
    const k = (r - 4) / 4
    let u = 0,
      v = 0
    for (let i = Math.max(2, Math.floor(k) - 1); i <= Math.min(12, Math.floor(k) + 2); i++) {
      const d = Math.abs(k - i)
      const w = (d < 1 ? 4 - 6 * d * d + 3 * d * d * d : (2 - d) ** 3) / 6
      const j = m * (i - 2)
      let R = X[j],
        T = 0,
        co = cs,
        si = ss
      for (let l = 1; l < m; l += 2) {
        R += X[j + l + 1] * co
        T += X[j + l] * si
        const next = co * cs - si * ss
        si = co * ss + si * cs
        co = next
      }
      u += R * w
      v += T * w
    }
    return { x: x + c * u - s * v, y: y + s * u + c * v, z }
  }
  function trace(p: Point) {
    let q = p
    for (let i = 0; i < 18; i++) {
      const a = label(q)
      const dx = p.x - a.x,
        dy = p.y - a.y
      if (Math.abs(dx) + Math.abs(dy) < 1e-12) return q
      q = { x: q.x + dx, y: q.y + dy, z: p.z }
    }
    throw Error('material inversion')
  }
  return { label, trace }
}

export function motion(frame: number, mode?: Seat, pitch?: number) {
  const step = seatIndex(frame)
  if (!mode || !step) return
  return {
    at: bow(step, pitch).at,
    shift: mode === 'bow' ? undefined : materialShift(mode, step, !!pitch),
  }
}
