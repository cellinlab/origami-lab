// A one-mode shear correction in a transverse section, units mm and radians.
// Work is divided by the tensile modulus, gauge and unit length along the fold.
import { kamiGauge } from './kami.ts'
export const h = kamiGauge / 2
export const apron = 1
export type Stock = { ratio: number; yieldWork: number }
export const trials = [
  { ratio: 0.001, yieldWork: 0 },
  { ratio: 0.001, yieldWork: 0.001 },
  { ratio: 0.018, yieldWork: 0.001 },
] as const
// Integrate through the entire thickness, not just the two skins.
function quadrature(n: number) {
  return Array.from({ length: n }, (_, i) => {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5)),
      d = 0
    for (let k = 0; k < 12; k++) {
      let a = 1,
        b = x
      for (let j = 2; j <= n; j++) [a, b] = [b, ((2 * j - 1) * x * b - (j - 1) * a) / j]
      d = (n * (x * b - a)) / (x * x - 1)
      x -= b / d
    }
    return { z: x * h, weight: 1 / ((1 - x * x) * d * d) }
  })
}
const gauss = quadrature(24)
export type Bend = { angle: number; width: number }
export function potential({ angle, width }: Bend, u: number, ratio: number) {
  let axial = 0,
    shear = 0,
    force = 0,
    tangent = 0,
    moment = 0
  const K = angle / width
  if (!(width > 0 && Math.abs(K) * h < 1 && ratio >= 0))
    throw RangeError('invalid curvature or stiffness')
  for (const { z, weight } of gauss) {
    for (let j = 0; j < 2; j++) {
      const a = j ? -1 / apron : 2 / width,
        k = j ? 0 : K
      const V = j ? 2 * apron : width
      const p = z * a,
        d = 1 - p * u,
        g = 1 - z * k
      if (!(d > 0)) throw RangeError('material reversal')
      const r = g - d
      const q = (ratio * g * g) / 3
      const f = (weight * V) / 2
      axial += (f * r * r) / d
      shear += (f * q * u * u) / d
      // Derivatives of ((g-d)^2 + q u^2)/d, d = 1 - p u.
      force += f * (p * ((g * g) / (d * d) - 1) + (q * u * (d + 1)) / (d * d))
      tangent += (2 * f * (p * p * g * g + q)) / (d * d * d)
      if (!j) moment -= (weight * z * (r + (ratio * g * u * u) / 3)) / d
    }
  }
  return { axial, shear, energy: axial + shear, force, tangent, moment }
}
export function relax(bend: Bend, stock: Stock, previous: number) {
  const { width, angle } = bend,
    { ratio, yieldWork: Y } = stock
  if (!(Y >= 0)) throw RangeError('invalid resistance')
  const state = (u: number) => potential(bend, u, ratio)
  // A change in the available width can force the previous material
  // position out of the open domain. Do not evaluate beyond the pole.
  const guard = ((1 - 1e-7) * Math.min(apron, width / 2)) / h
  const p = Math.max(-guard, Math.min(guard, previous))
  const old = state(p)
  let u = p
  if (Math.abs(old.force) > Y || p !== previous) {
    const direction = p !== previous ? Math.sign(p - previous) : -Math.sign(old.force)
    let left = direction > 0 ? p : -guard,
      right = direction > 0 ? guard : p
    u = Math.max(left, Math.min(right, angle / 2))
    for (let j = 0; j < 64; j++) {
      const { force, tangent } = state(u),
        res = force + Y * direction
      if (Math.abs(res) < 1e-14) break
      if (res < 0) left = u
      else right = u
      const guess = u - res / tangent
      u = guess > left && guess < right ? guess : (left + right) / 2
    }
  }
  const e = state(u)
  const loss = Y * Math.abs(u - previous)
  const residual =
    u === previous
      ? Math.max(0, Math.abs(e.force) - Y)
      : Math.abs(e.force + Math.sign(u - previous) * Y)
  if (!(residual < 1e-10)) throw Error('shear equilibrium unresolved')
  return { ...bend, ...e, u, loss, residual }
}
export type Result = ReturnType<typeof relax>
// Release an isolated constant-width strip at zero applied moment.
// This diagnostic changes neither the prescribed shell nor the play state.
export function release(bend: Result, stock: Stock) {
  const { width, u } = bend,
    { ratio, yieldWork: Y } = stock
  const force = (q: number) => potential({ width, angle: 2 * q }, q, ratio).force
  let a = 0,
    b = Math.abs(u)
  if (2 * b * h >= width) throw RangeError('unreachable stress free profile')
  if (force(b) > Y) {
    for (let j = 0; j < 55; j++) {
      const m = (a + b) / 2
      if (force(m) > Y) b = m
      else a = m
    }
  }
  const v = Math.sign(u) * b
  return {
    angle: 2 * v,
    u: v,
    loss: Y * Math.abs(u - v),
    ...potential({ width, angle: 2 * v }, v, ratio),
  }
}

// Independent of the trial energy. Bound the change in source span
// between the two circular skins using the inverse gradient's shear.
// Assumes preserved depth, a straight cylinder and no axial flow.
export function necessaryDeviation({ angle, width }: Bend) {
  if (!(width > h * Math.abs(angle))) throw RangeError('collapsed inner surface')
  return (h * Math.abs(angle)) / (width + 4 * h)
}
