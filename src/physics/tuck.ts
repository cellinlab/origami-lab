import { billSlope as m } from '../models/crane/pattern.ts'
const { sin, cos, atan2, hypot, abs, min, max, PI } = Math
const c = hypot(1, m)
export const radius = 0.49,
  offset = 0.04,
  core = 1.32
const D = 0.44
export type Local = readonly [number, number, number]

// u measures lateral distance in the opened packet, l points to the tip,
// and v is the signed offset from the first face of each four-ply half.
// Resettle the inner plies to clear the rolling spine. This is a prescribed
// displacement, not a friction law. The transition in v falls in the air
// gap between the first and fourth flats wherever their shifts differ.
function lateral(U: number, l: number, v: number, h: number) {
  const u = abs(U)
  const layer = Math.min(1, Math.max(0, (-v - 0.038) / 0.008))
  const rel = 0.4
  const spacing = Math.max(0.465, 3.77 - l * 0.195)
  const lobe = spacing <= 0.465 ? 0 : Math.max(0, Math.min(1, (spacing - u) / (spacing - 0.465)))
  const shift = Math.min(core - 0.38, (spacing - 0.465) * D) * Math.min(1, h * 3)
  return u + shift * (layer * lobe + rel * (1 - lobe))
}
// The far-field rays of the two mirrored halves meet at the same tip.
// Their projection through the original sector has angle 2n.
export function angles(h: number) {
  if (!(h >= 0 && h <= PI / 2)) throw RangeError('outside reverse')
  const n = atan2(sin(h), m)
  return { turn: 2 * n, fold: 2 * atan2(c * sin(n), cos(h) * cos(n)) }
}
export function hinge(h: number) {
  if (!(h >= 0 && h <= PI / 2)) throw RangeError('outside reverse')

  const s = sin(h),
    co = cos(h)
  const n = atan2(s, m),
    sn = sin(n),
    cn = cos(n)
  const g = sn * c,
    k = co * cn,
    delta = atan2(g, k)
  const jz = co / c,
    jd = Math.sqrt(1 - jz * jz)
  const R = radius
  const corr = R * (g - k * delta)
  const r = h ? core / h : Infinity
  return (U: number, l: number, v: number): Local => {
    if (h === 0) return [-v, l, U]
    const u = lateral(U, l, v, h)
    // Round the spine and the mirrored oblique creases with tangent arcs.
    const a = min(core, u) / r
    const x = r * (1 - cos(a)) + s * max(u - core, 0)
    const z = r * sin(a) + co * max(u - core, 0)
    const xu = sin(a),
      zu = cos(a)
    const A = x / s
    const b = (l - m * A) / c
    const phi = max(-delta, min(delta, b / R))
    const bExtra = b - R * phi
    const E = R * (g * delta + k - cos(phi)) + bExtra * sin(phi)
    const F = R * sin(phi) + bExtra * cos(phi) - k * b + offset * corr
    const f = cos(phi) - k
    const y = cn * l + sn * x + jz * F
    const bU = (-m * xu) / (c * s),
      bL = 1 / c
    const H = sin((min(1, u / core) * PI) / 2)
    const Hu = u > core ? 0 : (cos(((PI / 2) * u) / core) * PI) / (2 * core)
    const Z = z - jd * H * F
    // Unit normal of the rounded reference surface from its two
    // analytic tangents in the (bisector transverse, axial, height) frame.
    const Eu = sin(phi) * bU,
      Yu = sn * xu + jz * f * bU,
      Zu = zu - jd * (Hu * F + H * f * bU)
    const El = sin(phi) * bL,
      Yl = cn + jz * f * bL,
      Zl = -jd * H * f * bL
    const ne = Yu * Zl - Zu * Yl,
      ny = Zu * El - Eu * Zl,
      nz = Eu * Yl - Yu * El
    const weight = v / hypot(ne, ny, nz)
    const ex = E + weight * ne,
      ey = y + weight * ny
    return [ex * cn + ey * sn, ey * cn - ex * sn, Math.sign(U) * (Z + weight * nz)]
  }
}
export function unbase(a: number, b: number, z: number) {
  return [z, (m * a + b) / c, (m * b - a) / c] as const
}
export function project(x: number, l: number, z: number) {
  return [(x + m * l) / c, (l - m * x) / c, z] as const
}

export function transverse([u, l, v]: Local, h = PI / 2) {
  const t = lateral(u, l, v, h)
  const r = core / h
  const X = h === 0 ? 0 : r * (1 - cos(min(core, t) / r)) + sin(h) * max(t - core, 0)
  const A = h === 0 ? t : X / sin(h)
  return (l - m * A) / c
}
