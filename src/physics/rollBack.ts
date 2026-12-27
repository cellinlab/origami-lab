import { screen } from './prefold.ts'
import { R, over, land, pitch, crossSection } from './rollProfile.ts'
import { broad } from './loose.ts'
import { bill, mm, billSlope as m } from '../models/crane/pattern.ts'
import { kamiGauge } from './kami.ts'
import { perTurn } from './sequence.ts'
import type { Local } from './tuck.ts'
const { PI, abs, cos, sin, min, max, hypot } = Math
const c = hypot(m, 1)
const base = broad(perTurn)
export { land, firstArc, secondArc } from './rollProfile.ts'
export const rollSteps = 52,
  frontStop = perTurn + rollSteps,
  backStop = frontStop + rollSteps

function axis(degrees: number, start: number) {
  const a = (degrees * PI) / 180
  const nx = -sin(a),
    ny = cos(a)
  return { degrees, start, nx, ny, v: (x: number, y: number) => nx * x + ny * abs(y) - start }
}
export const axes = [axis(19.45, 0.425), axis(18.8, 2.78)]
export function rollBack(step: number) {
  if (!(step >= 0 && step <= backStop)) throw RangeError('rolling step')
  if (step <= perTurn) return broad(step).at
  const sections = [
    crossSection(min(1, (step - perTurn) / rollSteps)),
    crossSection(max(0, (step - frontStop) / rollSteps)),
  ]
  return (x: number, y: number, z = 0): Local => {
    const j = y < 0 ? 1 : 0,
      sign = j ? -1 : 1
    const axis = axes[j],
      s = axis.v(x, y)
    if (s <= 0) return base.at(x, y, z)
    const f = sections[j](s, z)
    const h = bill * mm - (x + axis.nx * (f.v - s))
    const center = (base.w0 * 2) / PI
    const Z = abs(y) + axis.ny * (f.v - s) - (base.w0 + sign * base.mid) + center
    return [(m * h - Z) / c, (h + m * Z) / c, base.mid + sign * (center - f.d)]
  }
}

export function rollIndex(frame: number) {
  if (!(frame >= 0 && frame <= perTurn + 6 * rollSteps)) throw RangeError('rolling frame')
  if (frame <= perTurn) return frame
  const rear = frame > perTurn + 3 * rollSteps
  const i = frame - perTurn - (rear ? 3 * rollSteps : 0)
  return (
    (rear ? frontStop : perTurn) +
    (i <= rollSteps ? i : i <= 2 * rollSteps ? 2 * rollSteps - i : i - 2 * rollSteps)
  )
}

export function clearances() {
  const q = kamiGauge / (2 * R),
    d = (PI + over) / (2 * rollSteps)
  return { lower: (1 - q) * cos(d) - (q * sin(d)) / (2 * rollSteps), upper: 1 + q, wall: cos(d) }
}

// The coordinates for all probes are on the original right-angle sector.
// The section line is parallel to the normal of the chosen oblique axis.
export function stripPoint(side: number, s: number) {
  const { nx, ny, start } = axes[side]
  return { x: 48 * ny + nx * (s + start), y: (side ? -1 : 1) * (-48 * nx + ny * (s + start)) }
}
export function inspectRoll(frame: number, side: number, radius: number) {
  const step = rollIndex(frame)
  const at = rollBack(step)
  const r = radius / Math.SQRT2
  const [a, b] = at(r, side ? -r : r),
    [x, y] = at(40, 0)
  const lateral = (m * (b - y) - (a - x)) / c
  const t = min(1, max(0, (step - (side ? frontStop : perTurn)) / rollSteps))
  const axis = axes[side]
  return {
    step,
    lateral,
    t,
    flat: axis.v(r, r) >= land && t === 1,
    cutoff: ((land + axis.start) * Math.SQRT2) / (axis.nx + axis.ny),
    at,
  }
}

// Length of a double-flat chord normal to the tutorial's narrowing
// direction. Invert both flats at the same X,Z instead of comparing two
// arbitrary free-edge marks. Only the overlap within this crop is counted.
export function doubleFlat(side: number, station: number) {
  if (!(station >= 20 && station <= 60 && (side === 0 || side === 1))) throw RangeError('station')
  const a = axes[side],
    alpha = PI / 16
  const tangent = base.w0 + base.mid * (side ? -1 : 1)
  const radius = (2 * base.w0) / PI
  const intercept = land + crossSection(1)(land).v
  function point(t: number) {
    const X = station * cos(alpha) - t * sin(alpha)
    const Y =
      station * sin(alpha) + t * cos(alpha) + tangent + radius * (cos(base.mid / radius) - 1)
    const v = a.nx * X + a.ny * Y - a.start
    const s = intercept - v
    const x = X + (s - v) * a.nx,
      y = Y + (s - v) * a.ny
    return { X, Y, x, y, conditions: [X - Y, Y - tangent, -v, s - land, x - y] }
  }
  let lo = -Infinity,
    hi = Infinity
  const p = point(0),
    q = point(1)
  for (const [i, u] of p.conditions.entries()) {
    const b = q.conditions[i] - u
    if (b > 0) lo = max(lo, -u / b)
    else if (b < 0) hi = min(hi, -u / b)
    else if (u < 0) return null
  }
  // The inner rim cannot cut either domain: the base's axial coordinate
  // exceeds 16 mm, and the return has a transverse coordinate >= land.
  for (const [x, y, dx, dy] of [
    [p.X, p.Y, q.X - p.X, q.Y - p.Y],
    [p.x, p.y, q.x - p.x, q.y - p.y],
  ]) {
    const b = x * dx + y * dy,
      d = dx * dx + dy * dy,
      h = b * b - d * (x * x + y * y - 63 ** 2)
    if (h < 0) return null
    lo = max(lo, (-b - Math.sqrt(h)) / d)
    hi = min(hi, (-b + Math.sqrt(h)) / d)
  }
  if (!(hi > lo)) return null
  const width = PI * (kamiGauge / (2 * screen) + pitch)
  return {
    lo,
    hi,
    length: hi - lo,
    centered: max(0, 2 * min(-lo, hi)),
    width,
    shift: (lo + hi) / 2,
  }
}

// Every stationary preimage (X,Y) lies in the disk of radius 63.
// The positive offset from that preimage to the ruler origin decreases
// the station coordinate, so station <= 63. For the returning preimage
// to be beyond the last bend, v <= crossSection(1)(land).v.
export function positiveLimit(side: number) {
  const a = axes[side],
    radius = (base.w0 * 2) / PI
  const offset = base.w0 + (side ? -1 : 1) * base.mid + radius * (cos(base.mid / radius) - 1)
  const delta = (a.degrees * PI) / 180 - PI / 16
  if (!(offset > 0 && delta > 0 && delta < PI / 2)) throw Error('invalid direction')
  return (crossSection(1)(land).v + 63 * sin(delta) + a.start - a.ny * offset) / cos(delta)
}

// Each side's overlap domain is convex (intersection of halfplanes
// and disks under affine maps). Four corners suffice for a rectangle.
export function sharedBand(start: number, end: number) {
  if (!(start < end)) throw RangeError('station range')
  const chords = [
    doubleFlat(0, start),
    doubleFlat(0, end),
    doubleFlat(1, start),
    doubleFlat(1, end),
  ]
  let lo = -Infinity,
    hi = Infinity
  for (const band of chords) {
    if (!band) return null
    lo = max(lo, band.lo)
    hi = min(hi, band.hi)
  }
  const width = PI * (kamiGauge / (2 * screen) + pitch)
  if (hi - lo < width) return null
  return { shift: (lo + hi) / 2, margin: (hi - lo - width) / 2, width }
}
