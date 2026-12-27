// An annular crop of ONE square corner. Arc length in the original,
// unfolded sheet is allocated to each of the seven physical returns.
// Units are mm, all angles radians. See specs/WRAP.md.
import { bill, billSlope as slope, H, mm } from '../models/crane/pattern.ts'
import { gauge, screen } from './prefold.ts'
import type { Step } from './body.ts'
const { PI, sin, cos, asin, abs, min, max, sqrt, hypot } = Math
const u = PI / 16
const left = [1, 0],
  right = [-cos(u), sin(u)]
const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1]
const edge = (j: number) => (j % 2 ? right : left)
const altitude = [3.5, 0.5, 1.5, 2.5]
export const bore = 6,
  end = 36
export const petalHalf = (1 - H) * mm,
  tip = (1 + H) * mm
// Reflect the extrapolated material origin over each developed mid-crease.
// Impose x = 0 on the two free paper edges after folding.
function develop(y: number) {
  const q = [[(-PI * altitude[0]) / 2, y]]
  for (let j = 1; j <= 3; j++) {
    const n = edge(j),
      p = q[j - 1],
      r = abs(altitude[j] - altitude[j - 1]) / 2
    q.push(p.map((x, i) => x - (2 * dot(n, p) + PI * r) * n[i]))
  }
  return q
}
const x0 = develop(0)[3][0]
const offsets = develop(x0 / (x0 - develop(1)[3][0]))
// The corner chart measures positive angular offset towards negative
// material y. Convert the left-handed (a,b,z) chart to the tutorial frame
// with one fixed reflection, also applied to overlays and camera targets.
export const axialSign = -1
export type Base = { a: number; b: number; z: number }
export function neck(pitch: number, extended = false) {
  if (!(pitch >= 0.08 && pitch <= 0.27)) throw RangeError('neck pitch')
  const q = offsets.map((p) => p.map((v) => v * pitch))
  const pivotX = -altitude[0] * pitch,
    pivotY = q[0][1] + bill * mm
  const c = hypot(1, slope)
  function base(x: number, y: number, z: number): Base {
    return {
      a: (x - pivotX + slope * (pivotY - y)) / c,
      b: (pivotY - y - slope * (x - pivotX)) / c,
      z,
    }
  }
  // Positive material angles start at the corner bisector. The second
  // half mirrors z but retains the *same* through-thickness coordinate.
  function ring(r: number) {
    if (!(extended && pitch <= 0.12 ? r >= 2.98 && r <= 63.01 : r >= bore && r <= end))
      throw RangeError('paper radius')
    const cuts = [0]
    for (let j = 0; j < 4; j++) {
      cuts.push(
        j * u - asin(dot(q[j], edge(j)) / r),
        j === 3 ? PI / 4 : (j + 1) * u + asin(dot(q[j], edge(j + 1)) / r),
      )
    }
    function at(theta: number, skin = 0) {
      const t = abs(theta),
        mirror = theta < 0 ? -1 : 1
      if (!(t <= PI / 4 + 1e-12 && abs(skin) <= gauge / 2)) throw RangeError('outside neck')
      for (let j = 0; j < 4; j++) {
        const s = j % 2 ? -1 : 1
        if (t < cuts[2 * j + 1]) {
          const n = edge(j),
            v = t - j * u
          const h = dot(q[j], n) + r * sin(v),
            along = -q[j][0] * n[1] + q[j][1] * n[0]
          // Use the forward (+y) ruling on each side of the wedge.
          const l = s * along + r * cos(v)
          const z = altitude[j] * pitch,
            other = j ? altitude[j - 1] * pitch : -z
          const radius = (z - other) / 2
          const w = radius + s * skin,
            angle = h / radius,
            off = w * sin(angle)
          return base(
            -s * l * n[1] + off * n[0],
            s * l * n[0] + off * n[1],
            mirror * ((z + other) / 2 + w * cos(angle)),
          )
        }
        if (t <= cuts[2 * j + 2] || j === 3) {
          const v = j * u + (j % 2 ? u : 0)
          return base(
            q[j][0] + s * r * sin(t - v),
            q[j][1] + r * cos(t - v),
            mirror * (altitude[j] * pitch + s * skin),
          )
        }
      }
      throw Error('unknown segment')
    }
    return { cuts, at }
  }
  return { pitch, q, ring, pivotX, pivotY, base }
}

// Fixed material width, progressively increasing curvature. A shift
// proportional to depth relieves longitudinal strain but introduces shear.
// The global map applies to the old folds too, without detaching their ends.
export function wrap(step: Step, pitch = 0.1, slip = 0, wide = false) {
  if (!(slip >= 0 && slip <= 1 && pitch >= 0.08 && pitch <= 0.27))
    throw RangeError('bend parameters')
  const high = step === 17 ? 3.5 * pitch : 0
  const half = gauge / 2 + high
  const radius = wide ? half / screen : gauge / (2 * screen) + high
  const width = PI * radius
  function bend(angle: number) {
    if (!(angle >= 0 && angle <= PI)) throw RangeError('turn')
    const k = angle / width
    const halfTurn = angle / 2
    function section(b: number, z: number) {
      const g = 1 - slip * k * z
      const t = max(-halfTurn, min(halfTurn, (k * b) / g))
      const inArc = abs(b) <= (width * g) / 2
      const u = inArc ? (1 - k * z) / g : 1
      return { phi: t + halfTurn, u, shear: t * u * slip }
    }
    function map({ a, b, z }: Base) {
      if (!angle) return { x: a, y: b, z }
      const g = 1 - slip * k * z,
        t = max(-halfTurn, min(halfTurn, (k * b) / g)),
        phi = t + halfTurn
      const tail = b - (t * g) / k
      return {
        x: a,
        y: -width / 2 + (1 / k - z) * sin(phi) + tail * cos(phi),
        z: z + 2 * (1 / k - z) * sin(phi / 2) ** 2 + tail * sin(phi),
      }
    }
    // Extremal singular values over the surrounding full solid slab.
    // Bound takes both limits at tangencies. The outer faces at the
    // tangencies may be outside the crop, so this is not a failure test.
    const scale = (z: number) => (1 - k * z) / (1 - slip * k * z)
    const stretches = [scale(-half), scale(half), 1].map((u) => {
      const v = u * halfTurn * slip
      const hi = (hypot(u + 1, v) + hypot(u - 1, v)) / 2
      return { hi, lo: u / hi }
    })
    const hi = max(...stretches.map((s) => s.hi)),
      lo = min(...stretches.map((s) => s.lo))
    return { map, section, hi, lo, angle }
  }
  return { bend, width, half, radius, pitch, slip, old: high ? gauge / pitch : 0 }
}
export type Trial = ReturnType<typeof wrap>
export function choosePitch() {
  let best = Infinity,
    choice = 0
  for (let i = 80; i <= 270; i++) {
    const t = wrap(17, i / 1000),
      bound = max(t.old, t.bend(PI).hi - 1)
    if (bound < best) {
      best = bound
      choice = t.pitch
    }
  }
  return choice
}
