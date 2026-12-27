import { subdivide } from './subdivide.ts'
import { billSlope } from '../models/crane/pattern.ts'
import { hinge, project, unbase } from './tuck.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { perTurn, folded, position, straight } from './sequence.ts'
import { knots, cols } from './feed.ts'

// Split shared edges once, including on both cut rims. Every child at
// the open-neck handoff is contained in its parent triangle before
// rounding. Label interpolation retains the original sector indices.
export function refine(
  p: Float32Array,
  start: number[],
  size = 0.12,
  band = { across: 1.65, along: 1.7, until: -8 },
) {
  const data = Array.from(p),
    rows = Array.from({ length: p.length / 3 }, (_, i) =>
      unbase(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]),
    )
  const labels = rows.map((_, i) => (i % (2 * cols - 1)) - (cols - 1))
  const { faces, parents } = subdivide(start, rows.length, (i, j) => {
    if (size === Infinity) return false
    const [x, y, z] = rows[i],
      [u, v, w] = rows[j]
    const U = Math.min(Math.abs(x), Math.abs(u))
    const diff = Math.abs(x - u)
    // Refinement band only. 1.704 is the nominal, rounded normalizer.
    const b1 = (y - billSlope * Math.abs(x)) / 1.704,
      b2 = (v - billSlope * Math.abs(u)) / 1.704
    if (!(
      (U < band.across && diff > size) ||
      (Math.min(b1, b2) < 1.5 && Math.max(b1, b2) > -1.5 && Math.abs(b1 - b2) > size) ||
      (Math.abs(v - y) > 1.0 && U < band.along && Math.max(y, v) > band.until)
    ))
      return false
    rows.push([(x + u) / 2, (y + v) / 2, (z + w) / 2])
    labels.push((labels[i] + labels[j]) / 2)
    for (let d = 0; d < 3; d++) data.push((data[3 * i + d] + data[3 * j + d]) / 2)
    return true
  })
  return { faces, rows, labels, parents, init: new Float32Array(data) }
}

export const openStep = perTurn * 6
export const unfolded = folded + knots
export const opened = unfolded + perTurn
export const increments = 60
export const finish = opened + increments
export const inclination = (i: number) => (i / increments) * (Math.PI / 2)

export function reverseMesh(previous = sequenceMesh(), fine = true) {
  const prev = previous.first.frame(openStep)
  const data = refine(prev, previous.first.faces, fine ? 0.12 : Infinity)
  const { init, rows } = data
  return {
    ...data,
    count: rows.length,
    steps: increments,
    frame(i: number) {
      if (!Number.isInteger(i) || i < 0 || i > increments) throw RangeError('reverse frame')
      if (!i) return init.slice()
      const bend = hinge(inclination(i))
      const result = new Float32Array(rows.length * 3)
      for (let j = 0; j < rows.length; j++) {
        result.set(project(...bend(...rows[j])), 3 * j)
      }
      return result
    },
  }
}

// No new press between the precrease and its release. Backtrack the
// last turn of assembly to open the packet before switching topology.
export function tuckPose(k: number) {
  if (!Number.isInteger(k) || k < 0 || k > finish) throw RangeError('tuck position')
  if (k >= opened) return { part: 'tuck', step: k - opened } as const
  if (k >= unfolded) return { part: 'first', step: openStep + opened - k } as const
  if (k >= straight) return { part: 'second', step: Math.min(k - straight, unfolded - k) } as const
  return { part: 'first', step: position(k).step } as const
}
