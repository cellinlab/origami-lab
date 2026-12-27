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
  const parents: [number, number][] = []
  let faces = start
  for (let step = 0; size < Infinity && step < 8; step++) {
    const out: number[] = []
    const memo = new Map<number, number>()
    function split(i: number, j: number) {
      const key = Math.min(i, j) * 2 ** 26 + Math.max(i, j)
      const had = memo.get(key)
      if (had != null) return had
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
        return -1
      const k = rows.length
      rows.push([(x + u) / 2, (y + v) / 2, (z + w) / 2])
      labels.push((labels[i] + labels[j]) / 2)
      parents.push([i, j])
      memo.set(key, k)
      for (let d = 0; d < 3; d++) data.push((data[3 * i + d] + data[3 * j + d]) / 2)
      return k
    }
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]]
      const x = split(a, b),
        y = split(b, c),
        z = split(c, a)
      function one(a: number, b: number, c: number, x: number) {
        out.push(a, x, c, x, b, c)
      }
      function two(a: number, b: number, c: number, x: number, y: number) {
        out.push(a, x, c, x, b, y, x, y, c)
      }
      if (x < 0 && y < 0 && z < 0) out.push(a, b, c)
      else if (x >= 0 && y >= 0 && z >= 0) out.push(a, x, z, x, b, y, z, y, c, x, y, z)
      else if (x >= 0 && y >= 0) two(a, b, c, x, y)
      else if (y >= 0 && z >= 0) two(b, c, a, y, z)
      else if (z >= 0 && x >= 0) two(c, a, b, z, x)
      else if (x >= 0) one(a, b, c, x)
      else if (y >= 0) one(b, c, a, y)
      else one(c, a, b, z)
    }
    faces = out
    if (!memo.size) break
  }
  if (rows.length >= 2 ** 26) throw Error('oversized refinement')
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
