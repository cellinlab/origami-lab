import { Vector3 } from 'three'
import { mm } from '../models/crane/pattern.ts'
import type { Sheet } from './body.ts'
import { gauge, screen } from './prefold.ts'

const X = new Vector3(1, 0, 0)
const { sin, cos, PI, hypot, sqrt } = Math
export const blend = 8,
  maxD = 0.1
export const timeOf = (a: number) => 5 + Math.acos(1 - (4 * a) / PI) / PI
export const stop = timeOf(Math.asin(maxD))
export const witness = timeOf(Math.acos(1 - screen))
export const alpha = (t: number) => (PI / 4) * (1 - cos(PI * (t - 5)))

// Smooth the absolute values in the unrolled formula of squash(). The
// transition is a single chart, including at the six-way intersection.
export function squareStart(t: number, sigma = blend) {
  if (!(t >= 5 && t < 6 && sigma >= 0 && Number.isFinite(sigma))) throw RangeError('square start')
  const a = alpha(t),
    c = cos(a),
    d = sin(a),
    e = (2 * d) / (1 + d * d),
    p = d * e
  function frame({ x, y }: Vector3) {
    const Y = hypot(y, sigma),
      g = Y ? y / Y : 0
    const r = x - Y,
      s = -x - Y,
      l = hypot(r, sigma),
      m = hypot(s, sigma)
    const plus = (r + l) / 2,
      minus = (s + m) / 2
    const A = l ? (1 + r / l) / 2 : 0.5,
      B = m ? (1 + s / m) / 2 : 0.5
    const S = A + B,
      D = A - B
    const center = new Vector3(x - p * (plus - minus), c * y, d * (mm - Y) - e * (plus + minus))
    const u = new Vector3(1 - p * S, 0, -e * D)
    const v = new Vector3(p * D * g, c, (e * S - d) * g)
    const normal = u.clone().cross(v).normalize()
    for (const q of [center, u, v, normal]) q.applyAxisAngle(X, -a)
    return { center, normal, u, v }
  }
  function map(u: Vector3) {
    const { center, normal } = frame(u)
    return center.addScaledVector(normal, u.z)
  }
  return { frame, map, a, c, d }
}

// Uniform bounds for every earlier time, every material point and
// every z in [-h/2,h/2]. See specs/PREFOLD.md for the derivation.
export function certificate(t: number, h = gauge, sigma = blend) {
  if (!(h > 0 && Number.isFinite(h) && sigma > 0)) throw RangeError('square bound')
  const { d, c } = squareStart(t, sigma)
  const e = (2 * d) / (1 + d * d),
    p = e * d
  const loss = 2 * p * (0.25 + 1 - 1 / Math.SQRT2)
  const off = p / 2
  const midMin = sqrt(Math.max(0, 1 - Math.max(loss, d * d) - off))
  const midMax = sqrt(1 + off)
  const curvature = hypot(3 * p, d + 3 * e) / sigma
  const reduction = midMin > 0 ? ((h / 2) * curvature) / midMin : Infinity
  // After undoing the final rigid rotation, bound the derivative of
  // displacement relative to the identity on the convex rest solid.
  const slope = hypot(d, e)
  const shift = hypot(Math.SQRT2 * p, 1 - c, slope)
  const normalTilt = midMin > 0 ? (Math.SQRT2 * slope) / midMin : Infinity
  const lipschitz = hypot(shift, normalTilt) + reduction
  const lower = midMin - reduction,
    upper = midMax + reduction
  return {
    lower,
    upper,
    lipschitz,
    clear: lipschitz < 1,
    within: lower >= 1 - screen && upper <= 1 + screen,
  }
}

// Equal subdivisions of the 150 mm square, rotated 45 degrees in XY.
export function startSheet(t: number, n = 40): Sheet {
  if (!Number.isInteger(n) || n < 2 || n % 2) throw RangeError('even subdivision count required')
  if (t > stop) throw RangeError('past verified portion')
  const state = squareStart(t)
  const u: Vector3[] = [],
    x: Vector3[] = [],
    d: Vector3[] = [],
    faces: Sheet['faces'] = []
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const point = new Vector3(((i - j) * 2 * mm) / n, ((i + j - n) * 2 * mm) / n, 0)
      const { center, normal } = state.frame(point)
      const k = u.length
      u.push(point)
      x.push(center)
      d.push(normal.multiplyScalar(gauge / 2))
      if (i && j) {
        const a = k - n - 2
        if ((i + j) % 2) faces.push([a, a + 1, k - 1], [a + 1, k, k - 1])
        else faces.push([a, a + 1, k], [a, k, k - 1])
      }
    }
  return { count: u.length, u, seed: u, faces, x, d }
}
