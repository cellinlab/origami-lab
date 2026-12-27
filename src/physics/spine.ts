import { billSlope as m } from '../models/crane/pattern.ts'
import { type Local } from './tuck.ts'
const { min, max, abs, sin, cos, hypot, atan2, PI } = Math
const c = hypot(m, 1)
// Millimetres. The far ends carry different circular arcs. Let the
// material width of the spine vary along l instead of demanding the
// length mismatch be absorbed by sliding on a prescribed surface.
export const movingBand = { radius: 0.65, width: 4.62 } as const
export const rejectedBand = { radius: 0.61, width: 4.42 } as const
export type Band = typeof movingBand | typeof rejectedBand
const offset = 0.04,
  root = 0,
  tip = 1,
  dist = 6
function moment(t: number) {
  return t < 0.001 ? t ** 3 * (1 / 3 - (t * t) / 30 + t ** 4 / 840) : sin(t) - t * cos(t)
}
export function spine(h: number, band: Band = movingBand, reform = false) {
  const { radius: R, width: core } = band
  if (!(h >= 0 && h <= PI / 2)) throw RangeError('spine angle')
  const co = cos(h),
    s = sin(h)
  const n = atan2(s, m),
    sn = sin(n),
    cn = cos(n)
  const g = sn * c,
    k = co * cn,
    d = atan2(g, k)
  const jz = co / c,
    jd = Math.sqrt(1 - jz * jz)
  // Beyond the circular portion, z = u cos(h) + r (sin h - h cos h).
  // Solve for the radius r=W/h that absorbs the requested height shift.
  const corr = R * moment(d),
    bot = h === 0 ? 0 : (jd * h) / moment(h)
  function param(l: number) {
    const sign = l < 0 ? -1 : 1
    const start = sign < 0 ? root : tip,
      span = sign * dist - start
    const t = max(0, min(1, (l - start) / span))
    const w = t * t * (3 - 2 * t),
      wl = (6 * t * (1 - t)) / span
    const C = w * (sign + offset) * corr,
      Cl = wl * (sign + offset) * corr
    const W = core - bot * C,
      Wl = -bot * Cl
    if (!reform) return { W, C, Cl, Wl }
    // A compact crown correction, zero slope at both ends. Apply it
    // after solving W so the developed widths in the far field stay put.
    const a = max(-1, min(1, (l + 1.2) / 2.9))
    const amplitude = 0.77 / (1 - ((1.2 - 0.3) / 2.9) ** 2) ** 2
    return {
      W,
      C: C - amplitude * corr * (1 - a * a) ** 2,
      Cl: Cl + (4 * amplitude * corr * a * (1 - a * a)) / 2.9,
      Wl,
    }
  }
  // Signed distance to the oblique crease, before the fillet.
  function transverse(U: number, l: number) {
    const u = abs(U)
    if (!h) return (l - m * u) / c
    const { W } = param(l),
      r = W / h
    const x = r * (1 - cos(min(u / r, h))) + s * max(u - W, 0)
    return (l - (m * x) / s) / c
  }
  // The v direction in this carrier is the normal of the zero-offset
  // surface. Its two tangents include the longitudinal derivative Wl.
  function map(U: number, l: number, v: number): Local {
    if (!h) return [-v, l, U]
    const u = abs(U)
    const { W, C, Cl, Wl } = param(l),
      r = W / h
    const a = min(u / r, h),
      tail = max(u - W, 0)
    const xu = sin(a),
      zu = cos(a)
    const x = r * (1 - zu) + s * tail
    const b = (l - (m * x) / s) / c
    const phi = max(-d, min(d, b / R)),
      extra = b - R * phi
    const sp = sin(phi),
      cp = cos(phi)
    const E = R * (g * d + k - cp) + extra * sp
    const F = R * sp + extra * cp - k * b + offset * corr
    // Preserve the full height on the tip. The derivative of the
    // transition also enters the carrier normal at nonzero depth.
    const rootLift = reform ? 0.75 : 1
    const span = 3.3 - 0.25
    const q = max(0, min(1, (l - 0.25) / span))
    const lift = rootLift + (1 - rootLift) * q * q * (3 - 2 * q)
    const rate = ((1 - rootLift) * 6 * q * (1 - q)) / span
    const shape = sin((min(1, u / W) * PI) / 2)
    const H = lift * shape
    const z = r * xu + co * tail - jd * H * (F - C)
    const y = cn * l + sn * x + jz * F
    const Hu = u > W ? 0 : (lift * (cos(((u / W) * PI) / 2) * PI)) / (2 * W)
    const Hl = (-Hu * u * Wl) / W + rate * shape,
      rl = Wl / h
    const xl = rl * (1 - zu - a * xu),
      zl = rl * (xu - a * zu)
    const bu = (-m * xu) / (c * s),
      bl = (1 - (m * xl) / s) / c
    const Fu = bu * (cp - k),
      Fl = bl * (cp - k)
    const Eu = bu * sp,
      Yu = sn * xu + jz * Fu,
      Zu = zu - jd * (Hu * (F - C) + H * Fu)
    const El = bl * sp,
      Yl = cn + sn * xl + jz * Fl,
      Zl = zl - jd * (Hl * (F - C) + H * (Fl - Cl))
    const ne = Yu * Zl - Zu * Yl,
      ny = Zu * El - Eu * Zl,
      nz = Eu * Yl - Yu * El
    const weight = v / hypot(ne, ny, nz)
    const ex = E + weight * ne,
      ey = y + weight * ny
    return [ex * cn + ey * sn, ey * cn - ex * sn, Math.sign(U) * (z + weight * nz)]
  }
  return { map, param, transverse }
}
