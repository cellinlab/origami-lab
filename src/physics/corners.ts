import { Vector3 } from 'three'
import type { SquareState } from './square.ts'

const r = 150 / Math.SQRT2
const material = [new Vector3(r, 0), new Vector3(-r, 0), new Vector3(0, r), new Vector3(0, -r)]

export function paperCorners(state: SquareState) {
  return material.map((p) => state.map(p))
}

export function cornerSpread(points: Vector3[]) {
  if (points.length !== 4) throw RangeError('expected four paper corners')
  const [a, b, c, d] = points
  const first = a.clone().lerp(b, 0.5),
    second = c.clone().lerp(d, 0.5)
  return {
    center: first.clone().lerp(second, 0.5),
    reach: a.distanceTo(b),
    vertical: c.distanceTo(d),
    offset: first.distanceTo(second),
    diameter: Math.max(
      a.distanceTo(b),
      c.distanceTo(d),
      a.distanceTo(c),
      a.distanceTo(d),
      b.distanceTo(c),
      b.distanceTo(d),
    ),
  }
}
