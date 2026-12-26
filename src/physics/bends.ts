import type { Lesson } from '../lesson.ts'
import { Vector3 } from 'three'

// Transverse cut at an interior edge midpoint. A tangent fillet has
// setback R tan(fold/2). Measure the two available straight runs to
// their first triangle boundaries. This is a local mesh-resolution
// diagnostic only. A physical bend can involve many more triangles.
export function filletRadius(a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
  const axis = b.clone().sub(a)
  const w = axis.length()
  if (!w) return 0
  axis.divideScalar(w)
  const side = (q: Vector3) => {
    const v = q.clone().sub(a)
    const x = axis.dot(v)
    v.addScaledVector(axis, -x)
    const h = v.length()
    // Similar triangles, including an obtuse opposite corner projection.
    return { ray: v.normalize(), run: (h * w) / (2 * Math.max(x, w - x)) }
  }
  const u = side(c),
    v = side(d)
  const run = Math.min(u.run, v.run)
  if (!run) return 0
  const cos = Math.min(1, Math.max(-1, u.ray.dot(v.ray)))
  return run * Math.sqrt((1 - cos) / (1 + cos))
}
export function makeBends(lesson: Lesson, d: number) {
  const pairs = new Map<string, number>()
  const hinges: [number, number, number, number][] = []
  for (const { ids } of lesson.triangles) {
    for (let i = 0; i < 3; i++) {
      const a = ids[i],
        b = ids[(i + 1) % 3],
        c = ids[(i + 2) % 3]
      const key = [Math.min(a, b), Math.max(a, b)].join()
      if (pairs.has(key)) hinges.push([a, b, c, pairs.get(key)!])
      else pairs.set(key, c)
    }
  }
  return (p: Vector3[]) => {
    let min = Infinity,
      edge: number[] = []
    const flags: number[][] = []
    for (const [a, b, c, e] of hinges) {
      const r = filletRadius(p[a], p[b], p[c], p[e])
      if (r < min) {
        min = r
        edge = [a, b]
      }
      if (r < d / 2) flags.push([a, b])
    }
    return { min, edge, flags, total: hinges.length }
  }
}
