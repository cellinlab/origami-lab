import { Vector3, Box3 } from 'three'
import { triangles } from '../models/crane/pattern.ts'
export function prism(points: Vector3[], d: number) {
  if (points.length !== 3) throw RangeError('expected three corners')
  const e = points.map((a, i) => points[(i + 1) % 3].clone().sub(a))
  const n = e[0].clone().cross(e[1])
  const len = e.map((v) => v.length()),
    total = len.reduce((a, b) => a + b)
  const radius = n.length() / total
  if (!(radius > 1e-10 && Number.isFinite(radius + d) && d > 0)) throw Error('degenerate prism')
  const o = points.reduce(
    (p, v, i) => p.addScaledVector(v, len[(i + 1) % 3] / total),
    new Vector3(),
  )
  n.normalize()
  const sides = e.map((v) => n.clone().cross(v).normalize())
  return {
    o,
    radius,
    n,
    faces: [n, ...sides],
    edges: [n, ...e.map((v) => v.normalize())],
    points,
    bounds: new Box3().setFromPoints(points).expandByScalar(d / 2),
    d,
  }
}
type P = ReturnType<typeof prism>
// Inset the three side planes of BOTH prisms by the same distance s,
// leaving the two thickness faces fixed. The triangular base scales by
// 1 - s / inradius about its incenter. Directions of edges and normals
// are constant, so each of the SAT overlap inequalities is affine in s.
// Return the supremum, in mm. This is not penetration in the normal direction.
export function inset(a: P, b: P) {
  if (!a.bounds.intersectsBox(b.bounds)) return 0
  let upper = Math.min(a.radius, b.radius)
  function axis(v: Vector3) {
    const r = v.length()
    if (r < 1e-12) return true
    const x = a.o.dot(v),
      y = b.o.dot(v)
    const thick = 0.5 * (Math.abs(a.n.dot(v)) * a.d + Math.abs(b.n.dot(v)) * b.d)
    let al = 0,
      ah = 0,
      bl = 0,
      bh = 0
    for (let i = 0; i < 3; i++) {
      const u = a.points[i].dot(v) - x,
        w = b.points[i].dot(v) - y
      al = Math.min(al, u)
      ah = Math.max(ah, u)
      bl = Math.min(bl, w)
      bh = Math.max(bh, w)
    }
    const left = x - y + thick + ah - bl,
      right = y - x + thick + bh - al
    if (Math.min(left, right) <= 1e-9 * r) return false
    const u = ah / a.radius - bl / b.radius,
      w = bh / b.radius - al / a.radius
    if (u > 0) upper = Math.min(upper, left / u)
    if (w > 0) upper = Math.min(upper, right / w)
    return upper > 1e-9
  }
  for (const v of a.faces) if (!axis(v)) return 0
  for (const v of b.faces) if (!axis(v)) return 0
  const v = new Vector3()
  for (const i of a.edges) for (const j of b.edges) if (!axis(v.crossVectors(i, j))) return 0
  return upper
}
// This is an additional test at a fixed instant. Do not use the counts
// to clear any moving pair or infer a fraction of overlapping paper.
export function whole(p: Vector3[], d: number) {
  const solids = triangles.map((tri) =>
    prism(
      tri.ids.map((k) => p[k]),
      d,
    ),
  )
  const rows: { i: number; j: number; depth: number; shared: number[] }[] = []
  for (let i = 0; i < solids.length; i++)
    for (let j = i + 1; j < solids.length; j++) {
      const depth = inset(solids[i], solids[j])
      if (depth > 1e-7)
        rows.push({
          i,
          j,
          depth,
          shared: triangles[i].ids.filter((k) => triangles[j].ids.includes(k)),
        })
    }
  return rows.sort((a, b) => b.depth - a.depth)
}
// Independently recover a strict interior point by clipping against all
// ten faces. Three active planes determine a vertex of the shrunken pair.
export function insidePair(a: P, b: P, amount: number) {
  const planes = (s: P) => {
    const bases = s.faces.slice(1).map((n, i) => ({ n, c: n.dot(s.points[i]) + amount }))
    const half = s.d / 2 - 1e-7
    for (const n of [s.n, s.n.clone().negate()]) bases.push({ n, c: n.dot(s.o) - half })
    return bases
  }
  const h = [...planes(a), ...planes(b)]
  for (let i = 0; i < h.length; i++)
    for (let j = i + 1; j < h.length; j++)
      for (let k = j + 1; k < h.length; k++) {
        const [u, v, w] = [h[i], h[j], h[k]]
        const point = new Vector3().crossVectors(v.n, w.n)
        const det = point.dot(u.n)
        if (Math.abs(det) < 1e-10) continue
        point
          .multiplyScalar(u.c)
          .addScaledVector(new Vector3().crossVectors(w.n, u.n), v.c)
          .addScaledVector(new Vector3().crossVectors(u.n, v.n), w.c)
          .divideScalar(det)
        if (h.every(({ n, c }) => point.dot(n) >= c - 1e-9)) return point
      }
}
export function fullSection(p: Vector3[], d: number) {
  const all = whole(p, d)
  const nonedge = all.filter((x) => x.shared.length < 2)
  const top = nonedge[0] ?? all[0]
  const get = (i: number) =>
    prism(
      triangles[i].ids.map((k) => p[k]),
      d,
    )
  const faceInset = Array<number>(triangles.length).fill(0)
  for (const { i, j, depth } of all) {
    faceInset[i] = Math.max(faceInset[i], depth)
    faceInset[j] = Math.max(faceInset[j], depth)
  }
  const sample = top && insidePair(get(top.i), get(top.j), 0.95 * top.depth)
  return {
    deep: all.filter((x) => x.depth > 0.2).length,
    wide: all.filter((x) => x.depth > 1).length,
    independent: all.filter((x) => !x.shared.length).length,
    maxInset: all[0]?.depth ?? 0,
    faceInset,
    top,
    sample,
  }
}
