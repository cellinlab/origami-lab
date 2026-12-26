import { Vector3 } from 'three'
import type { Sheet } from '../../src/physics/body.ts'
import { spectrum } from '../body/bulk.ts'
import type { Track } from '../../src/physics/path.ts'

type Pair = [Vector3, Vector3]
const cross = (a: Vector3, b: Vector3) => a.clone().cross(b)
const mixed = ([a, b]: Pair, [c, d]: Pair) => cross(a, d).add(cross(c, b)).multiplyScalar(0.5)
// Coefficients in z of the cross product of two tangents linear in z.
// With two different poses, the middle time coefficient is the
// polarization of the same quadratic form.
function area(a: Pair[], b: Pair[]) {
  return [mixed(a[0], b[0]), mixed(a[0], b[1]).lerp(mixed(a[1], b[0]), 0.5), mixed(a[1], b[1])]
}
function tangents(s: Sheet, [i, j, k]: number[]) {
  const a = s.u[j].x - s.u[i].x,
    b = s.u[k].x - s.u[i].x
  const c = s.u[j].y - s.u[i].y,
    d = s.u[k].y - s.u[i].y
  const det = a * d - b * c
  if (!(det > 0)) throw Error('reference winding')
  const at = (z: number): Pair => {
    const edge = (r: number) =>
      s.x[r].clone().sub(s.x[i]).addScaledVector(s.d[r].clone().sub(s.d[i]), z)
    const p = edge(j),
      q = edge(k)
    return [
      p.clone().multiplyScalar(d).addScaledVector(q, -c).divideScalar(det),
      q.multiplyScalar(a).addScaledVector(p, -b).divideScalar(det),
    ]
  }
  return [at(-1), at(1)]
}
export function wedgeCheck(track: Track) {
  const result = { jacobian: [1, 1], peak: 0, frame: -1, face: -1, node: -1, side: 0 }
  let a = track.frame(0)
  for (let k = 1; k < track.count; k++) {
    const b = track.frame(k)
    if (a.u !== b.u || a.faces !== b.faces) throw Error('changed wedge mesh')
    for (let i = 0; i < a.faces.length; i++) {
      const f = a.faces[i]
      const p = tangents(a, f),
        q = tangents(b, f)
      const start = area(p, p),
        middle = area(p, q),
        end = area(q, q)
      for (const j of f) {
        const u = a.d[j].clone().divideScalar(0.0355),
          v = b.d[j].clone().divideScalar(0.0355)
        // The determinant is affine in barycentric coordinates, quadratic
        // in normalized thickness and cubic in linear time.
        for (let z = 0; z < 3; z++) {
          const l = start[z],
            m = middle[z],
            r = end[z]
          const A = l.dot(u),
            B = (l.dot(v) + 2 * m.dot(u)) / 3,
            C = (r.dot(u) + 2 * m.dot(v)) / 3,
            D = r.dot(v)
          result.jacobian[0] = Math.min(result.jacobian[0], A, B, C, D)
          result.jacobian[1] = Math.max(result.jacobian[1], A, B, C, D)
        }
        // F is separately affine in time, thickness and material position.
        // Its spectral norm is convex along each coordinate separately.
        for (let t = k === 1 ? 0 : 1; t < 2; t++) {
          for (let z = 0; z <= 1; z++) {
            const [x, y] = (t ? q : p)[z]
            const F: [Vector3, Vector3, Vector3] = [x, y, t ? v : u]
            const high = Math.sqrt(spectrum(F, F)[1])
            if (!Number.isFinite(high)) throw Error('invalid stretch')
            if (high > result.peak)
              Object.assign(result, {
                peak: high,
                frame: k - 1 + t,
                face: i,
                node: j,
                side: z * 2 - 1,
              })
          }
        }
      }
    }
    a = b
  }
  return result
}
