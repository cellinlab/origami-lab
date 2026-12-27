// Independent 1 mm chords on the uncut material. Six different
// directions at each centre. The final frame picks the witness, then
// the display follows that same pair of labels back in time.
import { fieldAt, type Stage, type Point } from './warp.ts'
export type Span = { x: number; y: number; dx: number; dy: number }
// First failing nodes of measurePly --sweep, before and after the slip trial.
// Re-evaluate the complete grid at the selected node to find its worst line.
export const firstFailures = [
  [422, 428],
  [422, 423],
] as const
const directions = [
  [5, 0],
  [0, 5],
  [3, 4],
  [4, 3],
  [3, -4],
  [4, -3],
] as const
export type Sample = { span: Span; distance: number }
export const fieldSize = 201
export function chordMap(stage: Stage, viaMiddle = false) {
  if (stage.frame < 408 || stage.frame > 468) throw RangeError('expected beak turn')
  const map = fieldAt(stage)
  const margin = 5,
    width = fieldSize + 2 * margin
  const points = Array.from<Point | undefined>({ length: width * width })
  for (let i = 0; i < width; i++)
    for (let j = 0; j < width; j++) {
      const x = (100 + i - margin) / 10,
        y = (j - margin) / 10
      if (Math.abs(y) <= x) points[i + j * width] = map({ x, y, z: 0 })
    }
  const dist = (u: Point, v: Point) => Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z)
  const samples: (Sample | null)[] = []
  let worst: Sample | undefined
  let count = 0,
    over = 0
  for (let j = 0; j < fieldSize; j++)
    for (let i = 0; i < fieldSize; i++) {
      const x = 100 + i,
        y = j,
        k = i + margin + (j + margin) * width
      let peak: Sample | null = null
      for (const [a, b] of directions) {
        const u = points[k + a + b * width],
          v = points[k - a - b * width]
        if (!u || !v) continue
        // Each valid pair lies entirely in the convex part of the
        // sector covered here, so its material midpoint is present too.
        const d = viaMiddle ? dist(u, points[k]!) + dist(points[k]!, v) : dist(u, v)
        if (!peak || d > peak.distance)
          peak = { distance: d, span: { x: (x - a) / 10, y: (y - b) / 10, dx: a / 5, dy: b / 5 } }
        count++
        if (d > 1.02) over++
      }
      samples.push(peak)
      if (peak && (!worst || peak.distance > worst.distance)) worst = peak
    }
  if (!worst) throw Error('empty chord scan')
  return { samples, worst, count, over, viaMiddle }
}
