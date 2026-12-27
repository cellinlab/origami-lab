import type { Local } from './tuck.ts'
import { gauge, screen } from './prefold.ts'
import { assembly, position, perTurn } from './sequence.ts'
import { bill, billSlope as m, mm } from '../models/crane/pattern.ts'
const { sin, cos, hypot, abs, PI, min, max } = Math
const target = assembly(3 * perTurn),
  g = target.plus[2],
  c = hypot(1, m)
const r0 = 1.83,
  r = 2.01,
  end = 1.36,
  lo = 0.29
const width = PI * r,
  half = (PI * r0) / 2
const back = (g.nx + g.ny) * (2 * half - end) + 0.015
export const broadSteps = 3 * perTurn,
  flankEnd = 7 * perTurn,
  takeUp = 8 * perTurn,
  rejoin = flankEnd + takeUp
// Millimetres in the original flat corner. Make room for the front return
// by moving the centre line of the half-turn towards the rear flap.
export function broad(step: number) {
  if (!(step >= 0 && step <= broadSteps + takeUp)) throw RangeError('wide return')
  const [center, front, rear] = assembly(Math.min(step, broadSteps)).values
  // Narrow both oblique bends together at constant angular closure.
  // The width ratio between consecutive knots stays fixed. The junction
  // with the original narrow packet is the same at both thickness faces.
  const p = min(1, max(0, (step - broadSteps) / takeUp))
  const f = (width * (g.w / width) ** p - g.w) / (width - g.w)
  const d = 1 - f
  const mid = (end - half) * f
  const w0 = half * f + target.plus[0].w * d
  const w = width * f + g.w * d
  const start = lo * f + g.lo * d,
    far = back * f + g.lo * d
  const t = (center * PI) / 2,
    k = t / w0
  function at(X: number, Y: number, z = 0): Local {
    if (!t) {
      const h = bill * mm - X
      return [(h * m - z) / c, (h + m * z) / c, Y]
    }
    // The oblique return sits entirely on a straight flank of the centre
    // fold. Decide which arc to follow before applying either rotation.
    const sign = Y >= mid ? 1 : -1
    const aa = Y >= 0 ? front : rear
    const h = X * g.nx + abs(Y) * g.ny - (Y >= 0 ? start : far)
    let x = X,
      y = Y
    if (aa && h > 0) {
      if (abs(Y - mid) < w0 || sign * Y < 0) throw Error('intersecting crease bands')
      const turn = -PI * aa,
        curve = turn / w
      const b = curve * min(w, h),
        tail = max(h - w, 0)
      const d = sin(b) * (1 / curve - z) + cos(b) * tail - h
      x += d * g.nx
      y += sign * d * g.ny
      z = (2 * sin(b / 2) ** 2) / curve + cos(b) * z + tail * sin(b)
    }
    const v = sign * (y - mid),
      theta = k * min(w0, abs(Y - mid)),
      tail = abs(Y - mid) >= w0 ? v - w0 : 0
    const Z = (2 * sin(theta / 2) ** 2) / k + z * cos(theta) + sin(theta) * tail
    const H = bill * mm - x
    return [
      (m * H - Z) / c,
      (H + m * Z) / c,
      mid + sign * ((1 / k - z) * sin(theta) + cos(theta) * tail),
    ]
  }
  return { at, w0, w, mid, start, far, front, rear, center }
}

export function broadIndex(frame: number) {
  if (!Number.isInteger(frame) || frame < 0 || frame > rejoin) throw RangeError('wide frame')
  return frame <= flankEnd ? position(frame).step : broadSteps + frame - flankEnd
}

// Each material point lies in at most one curved band. In its transverse
// plane the Jacobian is a rotation times diag(1-z*k,1). Bound the
// interpolation of two such matrices including the off-diagonal term.
export function sweepBounds() {
  return [r0, r].map((radius, i) => {
    const q = gauge / (2 * radius)
    const angle = PI / ((i ? 2 : 4) * perTurn)
    return {
      min: (1 - q) * cos(angle) - (sin(angle) * q) / (2 * perTurn),
      max: 1 + q,
      wall: cos(angle),
    }
  })
}

// Same source positions on the old and new paths. During take-up the
// old path is already compressed. Compare to that held endpoint.
export function returnReading(frame: number, compact = false) {
  const step = broadIndex(frame)
  const old = assembly(min(step, broadSteps))
  const wide = broad(step)
  const at = compact
    ? (x: number, y: number, z = 0): Local => {
        const p = old.at(x, y, z)
        return [p.a, p.b, p.z]
      }
    : wide.at
  const { center, front, rear } = wide
  const w0 = compact ? old.plus[0].w : wide.w0,
    w = compact ? old.plus[2].w : wide.w
  const z0 = compact ? 0 : wide.mid
  const centerStrain = (gauge * center * PI) / (4 * w0)
  const frontStrain = (gauge * front * PI) / (2 * w)
  const maxStrain = max(centerStrain, frontStrain, (gauge * rear * PI) / (2 * w))
  const ray = 40 / Math.SQRT2
  const edge = at(ray, ray)
  const origin = at(40, 0)
  const [a, b] = edge
  const lateral = (m * (b - origin[1]) - (a - origin[0])) / c
  const foot: Local = [a + lateral / c, b - (m * lateral) / c, edge[2]]
  return {
    at,
    z0,
    w0,
    w,
    centerStrain,
    frontStrain,
    maxStrain,
    lateral,
    edge,
    foot,
    folded: front === 1,
  }
}

// Section normal to the oblique return, at a fixed axial station 40 mm
// from the virtual apex. Only valid once the centre has turned through pi.
export function profile(at: ReturnType<typeof broad>['at']) {
  const origin = at(40 * g.ny - 2 * g.nx, -40 * g.nx - 2 * g.ny)
  const locations = Array.from({ length: 301 }, (_, i) => -2 + (11 * i) / 300)
  for (let i = 0; i <= 100; i++) locations.push(0.28 + i * 0.002)
  locations.sort((a, b) => a - b)
  return [-gauge / 2, gauge / 2].map((z) =>
    locations.map((v) => {
      const [a, b, u] = at(40 * g.ny + v * g.nx, -40 * g.nx + v * g.ny, z)
      const x = -(m * (a - origin[0]) + b - origin[1]) / c
      const y = (m * (b - origin[1]) - a + origin[0]) / c
      return [g.nx * x + g.ny * y, u - origin[2]]
    }),
  )
}

// Necessary offsets for this family of non-overlapping circular returns.
// The paper includes a sector at the inner radius. The two tangencies
// of the centre fold straddle Y=0 and both side flaps turn by pi.
export function edgeLimit(thickness = gauge) {
  const radius = thickness / (2 * screen)
  const minHalf = (PI * radius) / 2
  if (minHalf < 3 / Math.SQRT2) throw Error('tangent may stop inside the cut')
  const worse = 2 * g.ny * minHalf
  return { radius, worse, either: worse - 3 / Math.SQRT2 }
}

// The material tangent rotation of a cylindrical band is a clipped
// linear ramp. Between two knots its largest angular change must
// occur at one of the four endpoints of those ramps.
type Ramp = readonly [number, number]
function turnDifference(a: Ramp, b: Ramp) {
  const fraction = ([start, w]: Ramp, x: number) => min(1, max(0, (x - start) / w))
  return (
    PI *
    max(...[a[0], b[0], a[0] + a[1], b[0] + b[1]].map((x) => abs(fraction(a, x) - fraction(b, x))))
  )
}
export function tightenBounds(intervals = takeUp) {
  if (!Number.isInteger(intervals) || intervals < 1) throw RangeError('take-up intervals')
  let delta = 0,
    lower = 1,
    upper = 1
  let a = broad(broadSteps)
  for (let i = 1; i <= intervals; i++) {
    const b = broad(broadSteps + (i * takeUp) / intervals)
    const center = turnDifference([a.mid - a.w0, 2 * a.w0], [b.mid - b.w0, 2 * b.w0])
    const side = max(
      ...(['start', 'far'] as const).map((k) => turnDifference([a[k], a.w], [b[k], b.w])),
    )
    // Allow a mark to move from one bend to another during this step.
    // The total frame change cannot exceed the sum of both rotations.
    const d = center + side
    const q = (PI * gauge) / (2 * min(2 * a.w0, 2 * b.w0, a.w, b.w))
    if (!(d < PI)) throw Error('excessive angular interval')
    delta = max(delta, d)
    lower = min(lower, cos(d / 2) - q)
    upper = max(upper, 1 + q)
    a = b
  }
  return { delta, min: lower, max: upper, wall: cos(delta / 2) }
}

function firstOver(key: 'centerStrain' | 'frontStrain') {
  for (let k = flankEnd + 1; k <= rejoin; k++) if (returnReading(k)[key] > screen) return k
  throw Error('unbracketed narrowing')
}
export const overAt = [firstOver('centerStrain'), firstOver('frontStrain')]

// The exact X,Z window checked by physics/loose/window.py. z in
// the renderer is the stacking direction U of that proof.
export function layerWindows(frame: number) {
  const i = broadIndex(frame)
  if (i !== 2 * perTurn && i < broadSteps) return null
  const { w0, w, mid } = broad(i)
  const R = (2 * w0) / PI,
    r = w / PI
  const heights = [-R - 2 * r, -R, R, R + 2 * r].slice(i === 2 * perTurn ? 1 : 0)
  const windows = heights.map((level) =>
    [
      [40, 9],
      [54, 9],
      [54, 13],
      [40, 13],
      [40, 9],
    ].map(([x, z]) => {
      const a = bill * mm - x
      return [(m * a - z) / c, (a + m * z) / c, mid + level] as const
    }),
  )
  return { windows, gap: 2 * min(R, r) - gauge }
}

// On a rotating circular band each transverse-depth Jacobian has the
// form Rot(theta) diag(rho,1). Keep the change in rho correlated with
// the time of the rotation. This bound only covers the wide folds,
// before any narrowing or migration of the crease boundaries.
export function broadSweep(thickness: number) {
  if (!(thickness > 0 && thickness < 2 * r0)) throw RangeError('thickness')
  return [r0, r].map((radius, j) => {
    const angle = PI / ((j ? 1 : 2) * perTurn)
    const q = thickness / (2 * radius),
      delta = q / perTurn
    // Order the knots from less to more bend. Even on the last chord
    // the two column lengths are at least a and b respectively.
    const b = 1 - q,
      a = b + delta,
      cross = delta * sin(angle)
    // Lower bound on squared first column minus the off-diagonal
    // magnitude. It is quadratic in time. The second column is a
    // chord of the unit circle and the same off-diagonal bound applies.
    const linear = 2 * a * (a - b * cos(angle)) + cross
    const quadratic = a * a + b * b - 2 * a * b * cos(angle) + cross
    const t = min(1, linear / (2 * quadratic))
    const first = a * a - t * (linear - t * quadratic)
    const second = cos(angle / 2) ** 2 - cross / 4
    return { min: Math.sqrt(max(0, min(first, second))), max: 1 + q }
  })
}
