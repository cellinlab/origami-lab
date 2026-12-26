import { Vector3 } from 'three'
import {
  B,
  C,
  D,
  H,
  K,
  bill,
  billSlope,
  beakSide,
  reliefSide,
  copies,
  material,
  mm,
  pitch,
  root,
  span,
  tilt,
} from './pattern.ts'
import type { Node, Panel, Pose } from './pattern.ts'
const { sin, cos, PI, atan2 } = Math
const xyz = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const X = xyz(1),
  Y = xyz(0, 1)
const turn = (p: Vector3, o: Vector3, axis: Vector3, angle: number) =>
  p.sub(o).applyAxisAngle(axis, angle).add(o)
export const beakStart = 16.4
export const clamp = (t: number) => Math.min(1, Math.max(0, t))
const ease = (t: number) => 0.5 - 0.5 * cos(PI * clamp(t))
const pulse = (t: number) => ease(1 - Math.abs(2 * t - 1))

const axes = [X, Y, xyz(1, 1).normalize(), xyz(-1, 1).normalize()]
export function preFoldPose(t: number, i = Math.min(3, Math.floor(t - 1))) {
  if (!Number.isInteger(i) || !axes[i] || !(t >= i + 1 && t <= i + 2))
    throw RangeError('pre-fold stage')
  const u = i === 2 ? (t - 3.25) / 0.75 : i === 3 ? (t - 4) / 0.75 : t - 1 - i
  const angle = PI * pulse(u) * (i < 2 ? 1 : -1)
  const flip = PI * (ease((t - 3) * 4) - ease((t - 4.75) * 4))
  return { i, axis: axes[i], angle, flip }
}

function flatSheet(n: Node, t: number) {
  const { x, y } = n.uv
  const p = xyz(x, y)
  const { axis, angle, flip } = preFoldPose(t)
  if (axis.x * y - axis.y * x > 0) p.applyAxisAngle(axis, angle)
  // Show the reverse side for both side-to-side creases.
  return p.applyAxisAngle(Y, flip)
}

// d travels from 0 to 1. O, L, W, M obey OM = ML = MW = sqrt(2)
// and OW = OL = 2. This branch puts the side corners inside the packet.
function squash(n: Node, face: Panel, u: number) {
  const { s, f, facet } = face,
    { x, y } = n.flat
  const a = (u * PI) / 2,
    d = sin(a),
    b = PI / 2 - 2 * Math.atan(d)
  const edge = xyz(s, -d, f * cos(a))
  const corner = facet <= 2 ? xyz(0, -2 * d, 2 * f * cos(a)) : xyz(2 * s * sin(b), -2 * cos(b))
  return edge
    .multiplyScalar(x)
    .addScaledVector(corner, (1 - y - x) / 2)
    .addScaledVector(Y, d)
    .applyAxisAngle(X, PI / 2 - a)
}

// The moving edge midpoint has to remain one paper half-edge away
// from BOTH corners. Solving that circle intersection gives the half-angle.
function petal(n: Node, face: Panel, lift: number, kite: number) {
  const { s, f, facet } = face
  const p = xyz(s * n.flat.x, n.flat.y)
  if (facet === 0 || facet === 4) return p
  const a = lift * PI
  const u = kite * PI + 2 * atan2(sin(PI / 8) * sin(a / 2), cos(a / 2))
  const w = xyz(0, H - (1 + H) * cos(a), f * (1 + H) * sin(a))
  const m = xyz((s * (1 + cos(u))) / 2, (H * (1 - cos(u))) / 2, (f * Math.hypot(1, H) * sin(u)) / 2)
  if (facet === 1) return p.addScaledVector(w.sub(xyz(0, B.y)), (C.y - n.flat.y) / (C.y - B.y))
  const bw = (n.flat.y - (D.y * (1 - n.flat.x)) / (1 - D.x)) / (B.y - D.y / (1 - D.x))
  const mw = 1 - bw - (1 - n.flat.x - bw) / (1 - D.x)
  p.addScaledVector(m.sub(xyz(s, 0)), mw)
  if (facet === 2) p.addScaledVector(w.sub(xyz(0, B.y)), bw)
  return p
}

function slim(n: Node, face: Panel, t: number) {
  const { s, f, turned } = face
  const p = xyz(s * n.petal.x, n.petal.y)
  if (turned)
    turn(p, xyz(0, -1), xyz(s * K, 1).normalize(), -s * f * PI * ease(t - (f > 0 ? 10 : 11)))
  return p
}

// A symmetric pair of pages opens by ±a about the spine. The common
// leg, beak or wing ray must project equally onto both crease axes.
// The nontrivial solution is a reflection in their bisector plane.
export type FoldGuide = { base: number; opening: number }
const pressed = { base: 1, opening: 0 }
export const assisted: FoldGuide = { base: 0.22, opening: 0.51 }
function finish(n: Node, face: Panel, t: number, pre: FoldGuide) {
  const { s, f, facet } = face,
    { x, y } = n.local
  const right = s > 0
  const open = right ? 13 : 15
  // On a pre-marked sheet allow both halves to stay apart through the
  // inside reverses. Close before deploying the wings (separate branch).
  const gap = pre.opening
  const spread = span * (gap ? ease((t - 17.4) / 0.6) : ease(t - 17))
  const a =
    (PI / 2) * (ease(t - open + 1) - ease(t - open)) +
    gap * (ease(t - open) + (right ? 0 : ease(t - 12) - ease(t - 14))) -
    gap * ease((t - 17) / 0.4) +
    spread
  const r = xyz(s * cos(a), 0, f * sin(a))
  const p = r.clone().multiplyScalar(x).addScaledVector(Y, y)
  if (facet === 1 || facet === 2) {
    const h = y - root - pitch * x
    if (h > 0 && spread > 0) {
      const theta = 2 * atan2(sin(spread), pitch)
      p.addScaledVector(xyz(0, cos(theta) - 1, f * sin(theta)), h)
    }
  }
  const m = tilt(s),
    depth = H - y - m * x
  if (facet < 3 || depth <= 0 || t <= open) return p
  const theta = 2 * atan2(m, cos(a))
  const d = xyz(s * sin(theta), cos(theta))
  p.addScaledVector(d.clone().add(Y), depth)
  if (right || t <= 16 || reliefSide(n.local) <= 0) return p
  const reach = beakSide(n.local)
  if (t < 17) {
    const e = xyz(s * cos(theta), -sin(theta))
    const crease = e.clone().addScaledVector(d, billSlope).normalize()
    if (!gap && t <= beakStart) {
      // Press both layers together, then return to the straight neck.
      if (reach <= 0) return p
      const pivot = xyz(0, H).addScaledVector(d, H + 1 - bill)
      return turn(p, pivot, crease, -PI * pulse((t - 16) / (beakStart - 16)))
    }
    // Keep the root fixed. At the pivot the two mirrored flaps temporarily
    // bend about a transverse line T perpendicular to the beak crease.
    // Only the beak sector and the small strip between T and the crease move.
    const beta = atan2(1, billSlope)
    const progress = gap ? ease(t - 16) : ease((t - beakStart) / (17 - beakStart))
    const gamma = 2 * atan2(cos(a), billSlope) * progress
    const along = reach > 0 ? x / sin(beta) : reliefSide(n.local) * cos(beta)
    if (gap) {
      // U is the shared crease in the opened page, N its normal.
      // Its rotated image U cos(delta)+N sin(delta) must have dot
      // product cos(beta) with the moving, common beak direction.
      const A = sin(beta) * cos(a) * sin(gamma) + cos(beta) * cos(gamma)
      const J = -sin(a) * sin(gamma)
      const delta = atan2(J, A) + Math.acos(Math.min(1, cos(beta) / Math.hypot(A, J)))
      const N = e.clone().multiplyScalar(-sin(a))
      N.z = f * cos(a)
      const U = e
        .clone()
        .multiplyScalar(cos(a) * sin(beta))
        .addScaledVector(d, cos(beta))
      U.z = f * sin(a) * sin(beta)
      p.addScaledVector(U, (cos(delta) - 1) * along)
      p.addScaledVector(N, sin(delta) * along)
    } else {
      const projection = cos(beta) / cos(beta - gamma)
      const lift = Math.sqrt(Math.max(0, 1 - projection * projection))
      p.addScaledVector(crease, (projection - 1) * along)
      p.z += f * lift * along
    }
    if (reach > 0)
      p.addScaledVector(e, reach * sin(gamma)).addScaledVector(d, reach * (cos(gamma) - 1))
  } else if (reach > 0) {
    // The tip is already tucked. Preserve its shared spine as the wings open.
    const angle = theta + 2 * atan2(cos(a), billSlope)
    p.addScaledVector(xyz(s * sin(angle), cos(angle)).sub(d), reach)
  }
  return p
}

export function locate(n: Node, face: Panel, t: number, pre = pressed) {
  if (t <= 5) return flatSheet(n, t)
  if (t <= 6) return squash(n, face, ease(t - 5))
  if (t <= 10) {
    const front = face.f > 0
    const kite = front ? ease(t - 6) - ease((t - 8) * 3) : pulse((t - 9) * 2)
    const lift = front ? ease((t - 8 - 1 / 3) * 1.5) : ease((t - 9.5) * 2)
    const p = petal(n, face, lift, kite * pre.base)
    if (t > 7 && t < 8 && p.y > H) turn(p, xyz(0, H), X, PI * pulse(t - 7) * pre.base)
    return p
  }
  if (t <= 12) return slim(n, face, t)
  return finish(n, face, t, pre)
}

export function simulate(t: number, check = false, pre = pressed): Pose {
  if (!Number.isFinite(t) || t < 1 || t > 18) throw new RangeError('step outside [1,18]')
  const points: Pose = new Array(material.length)
  for (const { vertex, point, face } of copies) {
    if (!check && points[vertex]) continue
    const p = locate(point, face, t, pre).multiplyScalar(mm)
    if (points[vertex] && points[vertex].distanceTo(p) > 1e-7)
      throw Error(
        'seam ' +
          vertex +
          ' at ' +
          t +
          ' ' +
          JSON.stringify({ face, point, p, prior: points[vertex] }),
      )
    points[vertex] = p
  }
  return points
}
