import assert from 'node:assert/strict'
import { broadSweep } from '../../src/physics/loose.ts'
import { section } from '../loose/roll.ts'
import { R, pitch, dimensions, crossSection, over } from '../../src/physics/rollProfile.ts'
import {
  guide,
  inclined,
  firstStop,
  front,
  aligned,
  compact,
  finish,
} from '../../src/physics/guide.ts'
import { rim, half, radius, inner, outer, rollStart, reach } from '../../src/physics/pleat.ts'
const { sin, cos, PI, abs, min, max } = Math
type Curve = ReturnType<typeof crossSection>
// In the oblique band's transverse coordinates interpenetration with the
// cylindrical core is excluded if EITHER V clears the core's end plane
// OR the outside skin clears its tangent plane, all the way along a chord.
function exterior(p: Curve, q: Curve, margin: number) {
  let nodes = 0
  function visit(l: number, h: number) {
    const m = (h + l) / 2,
      r = (h - l) / 2,
      A = p(m),
      B = q(m)
    nodes++
    const v0 = A.v + margin - r - half,
      v1 = B.v + margin - r - half
    const u0 = -A.d - r - 2 * half,
      u1 = -B.d - r - 2 * half
    const t = (u0 - v0) / (v1 - v0 - u1 + u0)
    const bound = min(max(v0, u0), max(v1, u1), t > 0 && t < 1 ? v0 + t * (v1 - v0) : Infinity)
    if (bound > 1e-7 && 1.83 + min(u0, u1) > 1e-7) return
    if (r < 1e-8) throw Error('core ambiguity ' + [m, A.v, A.d, B.v, B.d])
    visit(l, m)
    visit(m, h)
  }
  visit(0, 64)
  return nodes
}
function clearance() {
  let margin = 100
  // During reorientation, on a subinterval, offset a, and c-s are
  // increasing functions. Bound b by its larger endpoint value.
  for (let i = 0; i < 4096; i++) {
    const a = i / 4096,
      b = (i + 1) / 4096
    for (const [j, p] of inclined.entries()) {
      const angle = p.angle * (1 - b)
      const start = p.a * (1 - a) + rollStart * a
      const e = j ? 1.83 * PI - 1.36 : 1.36
      margin = min(margin, start / (cos(angle) - sin(angle)) - (e * (1 - b) + reach * b))
    }
  }
  assert.ok(margin > half)
  return margin
}
function metric(peak: number, rotation: number, variation: number) {
  const q = half * peak
  const lower = (1 - q) * cos(rotation / 2) - (variation * sin(rotation / 2)) / 2
  const upper = 1 + q
  assert.ok(
    lower >= 0.98 && upper <= 1.02 && cos(0.5 * (4 * peak + rotation)) > q,
    [lower, upper, rotation].join(','),
  )
  return { lower, upper }
}
export function audit() {
  const margin = clearance()
  let pairs = 0,
    depth = 0,
    boxes = 0,
    angle = 0
  function verify(...args: Parameters<typeof section>) {
    const v = section(...args)
    pairs += v.pairs
    depth = max(v.depth, depth)
  }
  for (let i = 0; i < front - firstStop; i++) {
    const A = crossSection(i / (front - firstStop)),
      B = crossSection((i + 1) / (front - firstStop))
    verify(A, B, -64, 64)
    boxes += exterior(A, B, margin)
  }
  const probe = (i: number) => {
    const g = guide(i)
    return (y: number) => {
      const p = g.at(0, y)
      return { v: p.v, d: p.u }
    }
  }
  for (let i = 0; i < finish; i++) {
    if (i >= firstStop && i < aligned) continue
    if (i >= aligned && i < compact) {
      const p = guide(i),
        q = guide(i + 1)
      const { slopeLength, land } = dimensions(p.delta, p.easing)
      assert.ok(slopeLength > 0 && land <= 16 && q.land <= 16)
      const A = p.sides[0].sec,
        B = q.sides[0].sec
      // Derivative of each angle w.r.t. material length is bounded by 1/R.
      for (let n = 0; n <= 8000; n++) {
        const s = n * 0.002
        angle = max(angle, abs(A(s).angle - B(s).angle) + 0.002 / R)
      }
    }
    verify(probe(i), probe(i + 1), -rim, rim)
  }
  const center = broadSweep(2 * half)[0]
  assert.ok(
    center.min >= 0.98 &&
      center.max <= 1.02 &&
      cos((4 / 1.83 + PI / (2 * firstStop)) / 2) > half / 1.83,
  )
  const limits = {
    center: { lower: center.min, upper: center.max },
    petal: metric(1 / R, (PI + over) / (front - firstStop), half / (R * (front - firstStop))),
    compact: metric(1 / R, angle, (2 * half) / R),
    slim: metric(1 / inner, PI / 56, half / inner),
    carried: metric(1 / R, PI / 56, 0),
    open: metric(1 / R, PI / 56, half / (28 * radius)),
  }
  return { pairs, depth, boxes, margin, angle, limits, locked: (pitch + half) / outer }
}
if (import.meta.main) console.log(audit())
