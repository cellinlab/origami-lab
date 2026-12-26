import { Line3, Vector3 } from 'three'
import { simulate } from '../models/crane/fold.ts'
import { triangles } from '../models/crane/pattern.ts'
import type { Sheet } from './body.ts'

// Test an interior edge once per stage at the pause and the endpoint.
// Keep the earliest non-flat witness, including temporary pre-creases.
function traceEdges() {
  const mates = new Map<string, number>()
  const edges: { a: number; b: number; left: number; right: number; first: number }[] = []
  triangles.forEach(({ ids }, left) => {
    ids.forEach((a, j) => {
      const b = ids[(j + 1) % 3]
      const right = mates.get([b, a].join())
      if (right !== undefined) edges.push({ a, b, left, right, first: 0 })
      else mates.set([a, b].join(), left)
    })
  })
  const flat = simulate(1)
  for (let step = 2; step <= 17; step++) {
    const mid = [0, 0, 1.5, 2.5, 3.625, 4.375][step] ?? (step === 17 ? 16.2 : step - 0.5)
    for (const t of [mid, step]) {
      const p = simulate(t)
      const normal = triangles.map(({ ids: [i, j, k] }) =>
        p[j].clone().sub(p[i]).cross(p[k].clone().sub(p[i])).normalize(),
      )
      for (const e of edges)
        if (!e.first && normal[e.left].dot(normal[e.right]) < 1 - 1e-8) e.first = step
    }
  }
  return edges
    .filter((e) => e.first)
    .map(({ a, b, first }) => ({ line: new Line3(flat[a], flat[b]), first }))
}
let cache: ReturnType<typeof traceEdges> | undefined
export function materialTrace(
  sheet: Pick<Sheet, 'faces' | 'u'>,
  step: number,
  edge: number[],
  tet: number,
) {
  const lines = (cache ??= traceEdges()).filter((l) => l.first <= step)
  const triangle = [...sheet.faces[Math.floor(tet / 3)]].sort((a, b) => a - b)
  // Tetrahedron j has the vertical edge at sorted index j, so that
  // vertex enters the undeformed barycenter twice.
  const marker = (indices: number[]) => {
    const point = indices
      .reduce((v, i) => v.add(sheet.u[i]), new Vector3())
      .divideScalar(indices.length)
    const candidates = lines
      .map(({ line, first }) => ({
        line,
        first,
        distance: point.distanceTo(line.closestPointToPoint(point, true, new Vector3())),
      }))
      .sort((a, b) => a.distance - b.distance)
    return { point, nearest: candidates[0], current: candidates.find((l) => l.first === step) }
  }
  const bend = marker(edge)
  const stretch = marker([...triangle, triangle[tet % 3]])
  return { lines, bend, stretch, separation: bend.point.distanceTo(stretch.point) }
}
