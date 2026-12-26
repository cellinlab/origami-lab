import { Plane, Triangle, Vector2, Vector3 } from 'three'
import { mm, triangles } from '../models/crane/pattern.ts'
import type { Lesson } from '../lesson.ts'

// At an interior point of the first triangle, test its projection on
// the second. The midpoint of the connector lies in both prisms if
// its orthogonal projections are interior and both plane distances < d/2.
export function interior(
  lesson: Lesson,
  t: number,
  left: number,
  right: number,
  weights: number[],
  d: number,
) {
  const p = lesson.simulate(t),
    u = lesson.grid?.(t) ?? lesson.material
  const [a, b] = [left, right].map((i) => {
    const [l, m, n] = triangles[i].ids.map((j) => p[j])
    return new Triangle(l, m, n)
  })
  const x = a.a
    .clone()
    .multiplyScalar(weights[0])
    .addScaledVector(a.b, weights[1])
    .addScaledVector(a.c, weights[2])
  const y = b.getPlane(new Plane()).projectPoint(x, new Vector3())
  const center = x.clone().lerp(y, 0.5)
  function test(face: Triangle, i: number) {
    const loc = face.getPlane(new Plane()).projectPoint(center, new Vector3())
    const bary = face.getBarycoord(loc, new Vector3())
    if (!bary) throw Error('singular triangle')
    const vertices = [face.a, face.b, face.c]
    const inside = Math.min(
      ...vertices.map(
        (_, k) =>
          (bary.getComponent(k) * 2 * face.getArea()) /
          vertices[(k + 1) % 3].distanceTo(vertices[(k + 2) % 3]),
      ),
    )
    const paper = triangles[i].ids.reduce(
      (q, j, k) => q.addScaledVector(u[j], bary.getComponent(k) * mm),
      new Vector2(),
    )
    return { inside, paper, normalClearance: d / 2 - loc.distanceTo(center) }
  }
  const first = test(a, left),
    second = test(b, right)
  const margin = Math.min(first.inside, second.inside)
  const depth = Math.min(first.normalClearance, second.normalClearance)
  return {
    t,
    left,
    right,
    center,
    margin,
    depth,
    materialMm: first.paper.distanceTo(second.paper),
    overlap: margin > 1e-7 && depth > 1e-7,
    distance: x.distanceTo(y),
  }
}

// Fixed barycentric witnesses in the audited mesh, independent of the
// grid of world-space rays. If a re-fit resolves one, retire it explicitly.
export function witness(lesson: Lesson, step: number, d: number) {
  if (step === 9) return interior(lesson, 9, 183, 153, [0.3, 0.65, 0.05], d)
  if (step === 17) return interior(lesson, 17, 199, 203, [0.2, 0.7, 0.1], d)
}
