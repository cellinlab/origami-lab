import type { Vector3 } from 'three'
import type { Piece } from './corner.ts'
import { gauge, screen } from './prefold.ts'

type Point = (a: number, b: number) => { center: Vector3; normal: Vector3 }
export function marks(piece: Piece, radius = 10, fraction = 0.5) {
  if (!(radius >= 6 && radius <= 14 && fraction >= 0.1 && fraction <= 0.9))
    throw RangeError('outside mark region')
  const wing = piece === 'wing',
    width = Math.PI / (wing ? 8 : 16)
  return Array.from({ length: wing ? 2 : 8 }, (_, k) => {
    const t = (k + (k % 2 ? 1 - fraction : fraction)) * width
    return { a: radius * Math.cos(t), b: radius * Math.sin(t) }
  })
}
// Matched material rays of the tutorial end up stacked with opposing
// normals. Distances below use the original material positions, before slip.
export function limits(piece: Piece, radius = 10, fraction = 0.5) {
  const list = marks(piece, radius, fraction)
  let shortest = Infinity
  for (let i = 1; i < list.length; i++) {
    const p = list[i - 1],
      q = list[i]
    shortest = Math.min(shortest, Math.hypot(q.a - p.a, q.b - p.b))
  }
  const maxTurn = Math.min(Math.PI, (shortest * 2 * screen) / (gauge * (1 - screen)))
  return {
    shortest,
    tilt: ((Math.PI - maxTurn) * 90) / Math.PI,
    required: (Math.PI * gauge) / (2 * shortest + Math.PI * gauge),
  }
}

export function measureMarks(piece: Piece, frame: Point, radius = 10, fraction = 0.5) {
  const pts = marks(piece, radius, fraction).map(({ a, b }) => frame(a, b))
  let diameter = 0,
    tilt = 0
  for (let i = 1; i < pts.length; i++) {
    for (let j = 0; j < i; j++) {
      diameter = Math.max(diameter, pts[i].center.distanceTo(pts[j].center))
    }
    tilt = Math.max(tilt, 90 - (pts[i - 1].normal.angleTo(pts[i].normal) * 90) / Math.PI)
  }
  return { diameter, tilt }
}

export function probeMarks(piece: Piece, frame: Point) {
  let excluded = 0,
    minTilt = 90,
    meanDiameter = 0,
    maxDiameter = 0,
    meanTilt = 0,
    groups = 0
  for (let i = 0; i < 21; i++)
    for (let j = 0; j < 21; j++) {
      const r = 6 + 0.4 * i,
        f = (10 + 4 * j) / 100
      const { tilt: minimum } = limits(piece, r, f)
      const { diameter, tilt } = measureMarks(piece, frame, r, f)
      if (tilt + 1e-6 < minimum) throw Error('material normal bound violated')
      if (minimum > 1e-8) excluded++
      groups++
      minTilt = Math.min(minTilt, minimum)
      meanDiameter += diameter
      maxDiameter = Math.max(maxDiameter, diameter)
      meanTilt += tilt
    }
  return {
    groups,
    excluded,
    minTilt,
    meanDiameter: meanDiameter / groups,
    maxDiameter,
    meanTilt: meanTilt / groups,
  }
}
