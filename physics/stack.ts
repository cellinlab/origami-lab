// Count material sheets through regular interior points of a flat packet.
// Boundary samples cannot distinguish coincident edges from distinct plies.
import { Vector2 } from 'three'
import { simulate } from '../src/models/crane/fold.ts'
import { triangles } from '../src/models/crane/pattern.ts'
export function pliesAt(t: 6 | 10 | 12, x: number, y: number) {
  const p = simulate(t)
  const P = new Vector2(x, y)
  const side = (a: Vector2, b: Vector2) => b.clone().sub(a).cross(P.clone().sub(a))
  return triangles.flatMap(({ ids, face }, i) => {
    const [a, b, c] = ids.map((k) => new Vector2(p[k].x, p[k].y))
    const d = [side(a, b), side(b, c), side(c, a)]
    if (Math.max(...d) > 1e-7 && Math.min(...d) < -1e-7) return []
    if (d.some((z) => Math.abs(z) < 1e-7)) throw Error('ambiguous point on edge')
    return [{ index: i, side: face.s, page: face.f, facet: face.facet }]
  })
}
export function strip(plies: number, thickness: number, angle: number, toolRadius: number) {
  if (
    ![plies, thickness, angle, toolRadius].every(Number.isFinite) ||
    !Number.isInteger(plies) ||
    plies < 1 ||
    thickness <= 0 ||
    angle < 0 ||
    angle > Math.PI ||
    toolRadius <= 0
  )
    throw RangeError('invalid coupon')
  const arcs = Array.from({ length: plies }, (_, i) => angle * (toolRadius + thickness * (i + 0.5)))
  const slip = arcs.at(-1)! - arcs[0]
  const stuck = angle ? slip / (arcs.at(-1)! + arcs[0]) : 0
  return { arcs, slip, stuck }
}
