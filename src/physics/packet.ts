// Transverse cuts on the actual flat facets of the tutorial, in mm.
// A is along the crease and b is positive toward the moving tip.
// This is a free-edge bound. Returned edges are NOT joined to adjacent
// facets or spliced into the independent 3-D trajectory. See specs/PACKET.md.
import { H, K, bill, billSlope, mm } from '../models/crane/pattern.ts'
import { gauge, screen } from './prefold.ts'
import type { Step } from './body.ts'

const { PI, min, max, sin, cos } = Math
const m = billSlope
const c = Math.hypot(m, 1)
export const packetGap = 0.005

// At a fixed A between the two crease endpoints, the two available
// runs to the polygon boundaries are affine and nonnegative.
export function footprint(step: Step, thickness = gauge) {
  if (!(thickness > 0 && Number.isFinite(thickness))) throw RangeError('paper thickness')
  const neck = step === 17
  const length = neck ? (c * K * bill * mm) / (1 + m * K) : (1 - H) * mm
  const plies = neck ? 8 : 1
  const slope = (1 + m * K) / (m - K)
  const runs = (a: number) => {
    if (!(a >= 0 && a <= length)) throw RangeError('crease station')
    return neck
      ? { minus: (length - a) * slope, plus: a / m }
      : { minus: length - a, plus: (length - a) / H }
  }
  const total = (a: number) => runs(a).minus + runs(a).plus
  const maxChord = max(total(0), total(length))
  const best = neck ? (length * m * slope) / (1 + m * slope) : 0
  const half = min(runs(best).minus, runs(best).plus)
  const freeRadius = thickness / (2 * screen) + (plies - 1) * thickness
  return {
    length,
    plies,
    runs,
    best,
    maxChord,
    centered: 2 * half,
    // Even ignoring all clearance and allowing the arc to move.
    needed: PI * freeRadius,
    criticalThickness: maxChord / (PI * (1 / (2 * screen) + plies - 1)),
  }
}

// Each ply bends about a common centre, with a constant radial separation.
// Symmetric material feed from both ends allows each midsurface to keep
// its length. The radii stay fixed as the arc grows and shrinks.
export function packet(step: Step, a: number, angle: number, thickness = gauge) {
  if (!(angle >= 0 && angle <= PI)) throw RangeError('packet angle')
  const chart = footprint(step, thickness)
  const radius = thickness / (2 * screen)
  const { minus, plus } = chart.runs(a)
  const pitch = thickness + packetGap
  const last = chart.plies - 1
  const outside = radius + last * pitch
  const limit = min(PI, (2 * min(minus, plus)) / outside)
  const arcStart = (-radius * angle) / 2
  function layer(i: number) {
    if (!(Number.isInteger(i) && i >= 0 && i <= last)) throw RangeError('packet layer')
    const r = radius + i * pitch
    const w = (r * angle) / 2
    function at(b: number, z = 0) {
      if (!(b >= -minus && b <= plus && Math.abs(z) <= thickness / 2))
        throw RangeError('outside material')
      const phi = max(0, min(angle, (b + w) / r))
      const tail = min(0, b + w) + max(0, b - w)
      return {
        x: arcStart + (r - z) * sin(phi) + tail * cos(phi),
        y: 2 * (r - z) * sin(phi / 2) ** 2 + z - i * pitch + tail * sin(phi),
        phi,
        stretch: Math.abs(b) < w ? 1 - z / r : 1,
      }
    }
    return { at, w, r, turn: at(plus).phi - at(-minus).phi }
  }
  const outer = layer(last)
  return {
    thickness,
    minus,
    plus,
    limit,
    layer,
    angle,
    turn: outer.turn,
    fits: angle <= limit,
    needed: angle * outside,
    slip: last * pitch * angle,
    center: { x: arcStart, y: radius },
  }
}
