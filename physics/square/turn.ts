import { cornerSpread, paperCorners } from '../../src/physics/corners.ts'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import type { Square } from '../../src/physics/square.ts'
import history from '../../src/physics/history.json' with { type: 'json' }

// The rigid rotation is constant in this continuation. At fixed material
// coordinates the position is a cubic in time, so four evaluations recover
// the exact controls up to roundoff. This does not apply to the earlier,
// rotating tutorial segment.
function cubic([a, b, c, d]: Vector3[]) {
  const inner = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) =>
    b
      .clone()
      .multiplyScalar(18)
      .addScaledVector(c, -9)
      .addScaledVector(a, -5)
      .addScaledVector(d, 2)
      .divideScalar(6)
  return [a, inner(a, b, c, d), inner(d, c, b, a), d]
}
function normal(tri: Vector3[][]) {
  const [a, b, c] = tri
  const edge = (p: Vector3[]) => p.map((x, i) => x.clone().sub(a[i]))
  const u = edge(b),
    v = edge(c)
  // Multiply two cubic Bernstein polynomials. The normal is unnormalized.
  const choose = [1, 3, 3, 1],
    den = [1, 6, 15, 20, 15, 6, 1]
  const result = den.map(() => new Vector3())
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      result[i + j].addScaledVector(u[i].clone().cross(v[j]), (choose[i] * choose[j]) / den[i + j])
  return result
}
export function tracePress(field: Square) {
  return history.map((row) => {
    const points = row.xy.map((p) => new Vector3(...p))
    const spans = Array.from({ length: field.count }, (_, i) => {
      const states = [0, 1, 2, 3].map((j) => field.at((i + j / 3) / field.count))
      const controls = points.map((p) => cubic(states.map((s) => s.map(p))))
      const [a, b] = row.faces.map((face) =>
        normal(face.map((id) => controls[row.ids.indexOf(id)])),
      )
      // A positive cross-cone dot product bounds the angle between
      // any two positive combinations, including at all shared times.
      let radians = 0
      for (const x of a)
        for (const y of b) {
          assert.ok(x.dot(y) > 1e-10)
          radians = Math.max(radians, Math.atan2(x.clone().cross(y).length(), x.dot(y)))
        }
      return (radians * 180) / Math.PI + 1e-6
    })
    const bound = Math.max(...spans)
    assert.ok(bound < row.forced)
    return { step: row.step, bound }
  })
}

// For every pair the relative vector lies in the convex hull of its
// four cubic controls. The diameter of the four corresponding corners
// at each control therefore bounds all six distances throughout a span.
export function cornerBounds(field: Square) {
  return Array.from({ length: field.count }, (_, i) => {
    const poses = [0, 1, 2, 3].map((j) => field.at((i + j / 3) / field.count))
    assert.ok(poses.every((p) => p.a === field.inc))
    const values = poses.map(paperCorners)
    const net = values[0].map((_, j) => cubic(values.map((p) => p[j])))
    return Math.max(...[0, 1, 2, 3].map((k) => cornerSpread(net.map((p) => p[k])).diameter)) + 1e-6
  })
}
