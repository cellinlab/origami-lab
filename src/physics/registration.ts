import { billSlope } from '../models/crane/pattern.ts'
import { screen } from './prefold.ts'
import { pitch } from './rollProfile.ts'
import { half } from './pleat.ts'
import { beak, stationAt } from './pleatProbe.ts'

const { PI, atan2, cos, sin, max, min, hypot, sqrt } = Math
const u = PI / 16
export const minimum = (PI * half * (1 - screen)) / screen
export const bestHeight = (beak * sin(u)) / (1 + cos(u) + billSlope * sin(u))
export const h0 = 0.1,
  h1 = 3.1
const scale = hypot(1, billSlope)
export const lineLength = scale * (h1 - h0)
export const halfWidth = 0.08
export const stack = [4, 1, 2, 3, 6, 7, 8, 5]

// At least one of seven successive gaps in polar angle is <= pi/14.
// Max squared distance over [lo,hi]^2 occurs at a corner of the box.
// Solve the two upper envelopes for the first possible hi.
export function radialFloor(radius: number) {
  const lo = radius / (1 + screen)
  const beta = PI / 14
  const equal = minimum / (2 * sin(beta / 2))
  if (lo >= equal) return lo
  const split = lo * cos(beta) + sqrt(minimum ** 2 - (lo * sin(beta)) ** 2)
  return min(equal, split)
}

// Compare material coordinates on the flat paper. The staggered bands
// are targets for an inverse problem, never separate moving pieces.
const inset = PI / 180
const spacing = (PI / 2 - 2 * inset) / 7
const near = 16.6,
  far = 24.7
export function offset(i: number) {
  return i % 2 ? far : near
}
export function angle(i: number) {
  return -PI / 4 + inset + i * spacing
}
function polar(r: number, a: number) {
  return { x: r * cos(a), y: r * sin(a) }
}
export function stripPoint(i: number, h: number, w = 0) {
  const a = angle(i),
    r = offset(i) + (h1 - h) * scale
  const sign = i % 2 ? -1 : 1
  return { x: r * cos(a) - sign * w * sin(a), y: r * sin(a) + sign * w * cos(a) }
}
export function stackedPoint(i: number, h: number, w = 0) {
  // The common tangent is (-m,1) in (X,H). Depth increases in the
  // viewing direction used for the layer test.
  return {
    x: stationAt(h) + w / scale,
    h: h + (w * billSlope) / scale,
    v: (stack.indexOf(i + 1) - 3.5) * pitch,
  }
}
export function registration(h: number) {
  if (!(h >= h0 && h <= h1)) throw RangeError('outside crease')
  const x = stationAt(h),
    r = hypot(x, h),
    a = atan2(h, x)
  const points = Array.from({ length: 8 }, (_, i) => {
    const t = -PI / 4 + i * u + (i % 2 ? u - a : a)
    return { ideal: polar(r, t), shifted: stripPoint(i, h) }
  })
  const shortest = max(0, 2 * min(h, x * sin(u) - h * cos(u)))
  const turn = min(180, (180 * shortest) / minimum)
  return {
    points,
    x,
    r,
    shortest,
    turn,
    required: (PI * half) / (shortest + PI * half),
    floor: radialFloor(r),
  }
}

export function stripBounds() {
  // As angular distance grows, so does the distance at fixed radii.
  // Adjacent centre segments achieve their minimum at these two ends.
  const r = near + lineLength
  if (far * cos(spacing) < r) throw RangeError('not an endpoint minimum')
  const opposite = hypot(r - far * cos(spacing), far * sin(spacing)) - 2 * halfWidth
  const same = 2 * near * sin(spacing) - 2 * halfWidth
  const margin = min(
    ...Array.from({ length: 8 }, (_, i) => {
      const t = angle(i) + PI / 4 - i * u
      return offset(i) * sin(min(t, u - t)) - halfWidth
    }),
  )
  const targetDiameter = hypot(lineLength, 2 * halfWidth, 7 * pitch)
  const apexMargin = near * (1 + screen) - hypot(hypot(stationAt(h1), h1) + halfWidth, 3.5 * pitch)
  return { opposite, same, margin, targetDiameter, apexMargin }
}

// With a single translational bend the two longitudinal directions
// reflect across their angle bisector. Its axial coordinate is invariant.
export function axialMismatch(i: number) {
  if (!Number.isInteger(i) || i < 0 || i >= 7) throw RangeError('pair')
  const a = stripPoint(i, h1),
    b = stripPoint(i + 1, h1)
  const axis = (angle(i) + angle(i + 1)) / 2
  return Math.abs((b.x - a.x) * cos(axis) + (b.y - a.y) * sin(axis))
}

// Minimise the worst endpoint residual without even enforcing alignment
// of the strip tangents. In the angle bisector frame the differences are
// (A, M+/-D). The optimum axis is perpendicular to (A,M).
export function bestAxis() {
  const A = axialMismatch(0),
    M = (near + far + lineLength) * sin(spacing / 2),
    D = lineLength * sin(spacing / 2)
  const r = hypot(A, M)
  return { A, M, D, minimax: (A * D) / r }
}
