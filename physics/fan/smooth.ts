import { rigidPatch } from '../../src/physics/panel.ts'
import { Vector3 } from 'three'
import { gauge, screen } from '../../src/physics/prefold.ts'

// A necessary test for a smooth, constant-thickness normal extrusion
// over the convex hull of FOUR material points. See specs/FIBERS.md.
// It does not assume that either flat mesh triangle survives smoothing.
function differences(p: Vector3[]) {
  if (p.length !== 4) throw new Error('expected four points')
  return p.slice(1).map((v) => v.clone().sub(p[0]))
}

// Max norm of sum_i y_i a_i over |y_i| <= bounds[i]. A convex norm
// attains its maximum at a box vertex. Opposite vertices give the same norm.
function box(a: Vector3[], bounds: number[]) {
  let maximum = 0
  for (let k = 0; k < 8; k++) {
    const v = new Vector3()
    for (let i = 0; i < 4; i++) v.addScaledVector(a[i], (k & (1 << i) ? -1 : 1) * bounds[i])
    maximum = Math.max(maximum, v.length())
  }
  return maximum
}
export function smoothLimit(rest: Vector3[], samples: Vector3[][]) {
  if (rest.length !== 4 || samples.length < 2) throw new Error('incomplete history')
  const c = rest.reduce((s, v) => s.add(v), new Vector3()).multiplyScalar(0.25)
  const lo = 1 - screen,
    hi = 1 + screen
  const kappa = (hi ** 2 - lo ** 2) / (2 * gauge * lo)
  const errors = rest.map((p) => (hi * kappa * p.distanceToSquared(c)) / 2)
  let move = Infinity,
    thickness = 0
  const ones = [1, 1, 1, 1]
  let left = differences(samples[0])
  for (const frame of samples.slice(1)) {
    const right = differences(frame)
    const cofactor = (x: Vector3[], y: Vector3[]) =>
      x.map((_, i) => new Vector3().crossVectors(x[(i + 1) % 3], y[(i + 2) % 3]))
    // Bernstein coefficients of the adjugate of the three difference rows.
    const cross = cofactor(left, right),
      reverse = cofactor(right, left)
    const A = [
      cofactor(left, left),
      cross.map((v, i) => v.lerp(reverse[i], 0.5)),
      cofactor(right, right),
    ]
    const f = (i: number) => left[0].dot(A[i][0])
    const g = (i: number) => right[0].dot(A[i][0])
    const det = [f(0), (2 * f(1) + g(0)) / 3, (f(2) + 2 * g(1)) / 3, g(2)]
    const lower = Math.max(Math.min(...det), -Math.max(...det)) - 1e-12
    // If singular or too close to zero this test gives no obstruction.
    if (!(lower > 0)) return null
    let offset = 0,
      unit = 0
    for (const cols of A) {
      const a = [cols.reduce((s, v) => s.sub(v), new Vector3()), ...cols]
      offset = Math.max(offset, box(a, errors))
      unit = Math.max(unit, box(a, ones))
    }
    move = Math.min(move, (lower - offset) / unit)
    thickness = Math.max(thickness, (gauge * offset) / lower)
    left = right
  }
  return { move: Math.max(0, move - 1e-10), thickness: thickness + 1e-10 }
}

// Bound the residual of the moving rigid patch at all intermediate times.
// The relative point coordinates and cross covariance are affine in time.
// Stay away from loss of rank, then use the polar factor perturbation bound.
export function repairEnvelope(rest: Vector3[], frames: Vector3[][], weights: number[]) {
  if (frames.length < 2) throw Error('no interval')
  let peak = 0,
    minimum = 0
  for (let k = 1; k < frames.length; k++) {
    const p = frames[k - 1],
      q = frames[k]
    const l = rigidPatch(rest, p, weights),
      r = rigidPatch(rest, q, weights)
    minimum = Math.max(minimum, l.rms, r.rms)
    const speed = Math.hypot(l.a.distanceTo(r.a), l.b.distanceTo(r.b))
    const delta = Math.max(...l.r.map((v, i) => v.distanceTo(r.r[i])))
    const radius = Math.max(...l.u.map((v) => v.length()))
    const subdivisions = 256
    for (let i = 0; i < subdivisions; i++) {
      const mid = rigidPatch(
        rest,
        p.map((v, j) => v.clone().lerp(q[j], (i + 0.5) / subdivisions)),
        weights,
      )
      const d = speed / (2 * subdivisions)
      const { a, b } = mid
      const lower =
        new Vector3().crossVectors(a, b).length() / Math.hypot(a.length(), b.length()) - d - 1e-12
      if (!(lower > 0)) throw Error('unresolved motion')
      peak = Math.max(peak, mid.move + delta / (2 * subdivisions) + (radius * d) / lower + 1e-9)
    }
  }
  return { peak, minimum: Math.max(0, minimum - 1e-9) }
}

// A second necessary condition if a full disk of material around the
// midpoint also obeys the limits. The disk projects locally invertibly
// onto its central tangent plane. See specs/FIBERS.md for the lift.
export function diskLimit(rest: Vector3[], frames: Vector3[][]) {
  if (rest.length < 2 || frames.length < 2 || frames.some((f) => f.length !== rest.length))
    throw Error('incomplete history')
  const lo = 1 - screen,
    hi = 1 + screen,
    kappa = (hi ** 2 - lo ** 2) / (2 * gauge * lo)
  let best = { move: 0, pair: [-1, -1], radius: 0, length: 0, minimum: 0, actual: 0 }
  for (let i = 0; i < rest.length; i++)
    for (let j = 0; j < i; j++) {
      const center = rest[i].clone().lerp(rest[j], 0.5)
      const length = rest[i].distanceTo(rest[j])
      const radius = 0.55 * length
      if (
        (Math.abs(center.x) + Math.abs(center.y)) / Math.SQRT2 + radius >= 75 - 1e-9 ||
        kappa * radius >= Math.PI / 2
      )
        continue
      const m = lo * Math.cos(kappa * radius)
      if (m * radius <= (hi * length) / 2 + 1e-9) continue
      const minimum = m * length
      const actual = Math.max(...frames.map((q) => q[i].distanceTo(q[j])))
      const move = (minimum - actual) / 2 - 1e-9
      if (move > best.move) best = { move, pair: [j, i], radius, length, minimum, actual }
    }
  return best
}
