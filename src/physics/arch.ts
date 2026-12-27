import { Vector3 } from 'three'
import type { Sheet } from './body.ts'
import { gauge, screen } from './prefold.ts'
import type { SquareState } from './square.ts'

// Specific to the two reflection planes of the square continuation.
// See specs/PRESS.md. This is a necessary bound, not an achievable gap.
export function symmetricHeightBound(side = 150, thickness = gauge, strain = screen) {
  if (!(side > 0 && thickness > 0 && strain > 0 && strain < 1 && Number.isFinite(side + thickness)))
    throw RangeError('invalid symmetric sheet')
  const run = ((1 - strain) * side) / Math.SQRT2
  const outside = thickness / (2 * strain) + thickness / 2
  return (2 * run * outside) / Math.hypot(run, outside)
}

// Use the displayed grid only to pick a material site. Between knots,
// re-evaluate both physical skin points on the continuous sheet.
export function archWitness(sheet: Sheet, state: SquareState) {
  const axis = new Vector3(0, Math.cos(state.a), -Math.sin(state.a))
  let site = 0,
    height = -Infinity
  for (const [i, p] of sheet.x.entries()) {
    if (sheet.u[i].x < 0 || sheet.u[i].y < 0) continue
    const y = axis.dot(p) + Math.abs(axis.dot(sheet.d[i]))
    if (y > height) {
      height = y
      site = i
    }
  }
  const u = sheet.u[site].clone()
  u.z = state.frame(u).normal.dot(axis) >= 0 ? gauge / 2 : -gauge / 2
  const v = new Vector3(u.x, -u.y, u.z)
  const a = state.map(u),
    b = state.map(v)
  const lower = a.dot(axis) - b.dot(axis)
  return { a, b, u, v, lower, axis }
}
export type Arch = ReturnType<typeof archWitness>

// A dimension line outside the sheet. The two leaders end at actual
// surface locations. Its length is the projected point separation.
export function heightLines({ a, b, axis }: Arch) {
  const x = 52
  const top = a.clone().setX(x),
    bottom = b.clone().setX(x)
  const lines = [a, top, b, bottom, top, bottom]
  for (const [point, sign] of [
    [top, -1],
    [bottom, 1],
  ] as const) {
    for (const offset of [-1.1, 1.1])
      lines.push(
        point,
        point
          .clone()
          .addScaledVector(axis, sign * 2.4)
          .setX(x + offset),
      )
  }
  return lines
}
