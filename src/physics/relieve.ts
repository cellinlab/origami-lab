import { mm } from '../models/crane/pattern.ts'
import { returnMarks } from './returnMarks.ts'
import { Vector3 } from 'three'
import { gauge } from './prefold.ts'
import { type SquareState, skinPair } from './square.ts'
import { type Petal, surfaceWitness } from './petal.ts'

import probe from './contactWindow.json' with { type: 'json' }
export const overlapMarks = probe.uv
const point = ([a, b]: number[]) => new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)
export const refoldKnot = 449
export const correctionKnot = 418
export const correctionPoint = point([267, 866].map((v) => (v * 150) / (24 * 112))).setZ(gauge / 2)
export function correction(path: Petal, h = 1e-4) {
  if (path.fork === null) throw Error('missing relief witness')
  return surfaceWitness(path, correctionKnot, correctionPoint, h)
}

export function contactReading(state: SquareState) {
  const a = state.frame(point(overlapMarks[0]))
  const b = state.frame(point(overlapMarks[1]))
  const pair = skinPair(state, overlapMarks, [-1, -1])
  const direction = b.center.clone().sub(a.center).normalize()
  // Project the two marked thickness lines onto the line of centres.
  // A negative projected gap alone would not prove a crossing.
  const depths = [a.normal.dot(direction), -b.normal.dot(direction)]
  const common = (q: typeof a) => q.center.clone().addScaledVector(q.normal, -pair.mid / 2)
  return {
    ...pair,
    depths,
    residual: common(a).distanceTo(common(b)),
    gap: pair.mid + (gauge / 2) * (depths[0] + depths[1]),
  }
}

// Local X goes right from the neck corner. Positive local Y points
// toward negative sheet Y. The neck viewer mirrors its first axis,
// so a positive local thickness offset remains on the positive skin.
export const neckProbes = returnMarks.map(
  ({ x, y }, i) => new Vector3(x - 2 * mm, -y, i === 0 ? -gauge / 2 : gauge / 2),
)
export const across = new Vector3(-Math.sin(Math.PI / 8), -Math.cos(Math.PI / 8), 0)
export const reach = 3
export function foldAtMarks(state: SquareState) {
  return neckProbes.map((probe) => {
    const flank = (offset: number) =>
      state.frame(probe.clone().addScaledVector(across, offset)).normal
    const ink = (offset: number) => state.map(probe.clone().addScaledVector(across, offset))
    const width = 1e-4
    const stretch = ink(width).distanceTo(ink(-width)) / (2 * width)
    return { pos: ink(0), stretch, angle: (flank(-reach).angleTo(flank(reach)) * 180) / Math.PI }
  })
}
