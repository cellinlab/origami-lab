import { Triangle, Vector3 } from 'three'
import type { Pose } from '../src/models/crane/pattern.ts'

// Clip two coplanar triangles and retain an interior point. Edge/point
// contacts have no area and therefore do not define a stack.
function overlap(a: Triangle, b: Triangle, n: Vector3) {
  let poly = [a.a, a.b, a.c]
  for (const [p, q] of [
    [b.a, b.b],
    [b.b, b.c],
    [b.c, b.a],
  ]) {
    const inward = n.clone().cross(q.clone().sub(p)).normalize()
    const next: Vector3[] = []
    for (let i = 0; i < poly.length; i++) {
      const v = poly[i],
        w = poly[(i + 1) % poly.length]
      const x = v.dot(inward) - p.dot(inward),
        y = w.dot(inward) - p.dot(inward)
      if (x >= 0) next.push(v)
      if (x * y < 0) next.push(v.clone().lerp(w, x / (x - y)))
    }
    poly = next
    if (poly.length < 3) return
  }
  let area = 0
  for (let i = 2; i < poly.length; i++)
    area += new Triangle(poly[0], poly[i - 1], poly[i]).getArea()
  if (area < 1e-7) return
  return poly.reduce((v, p) => v.add(p), new Vector3()).divideScalar(poly.length)
}
type Mesh = { ids: number[] }[]
function faces(p: Pose, tris: Mesh) {
  return tris.map(({ ids: [i, j, k] }) => {
    const tri = new Triangle(p[i], p[j], p[k])
    return { tri, normal: tri.getNormal(new Vector3()) }
  })
}
function apply(tri: Triangle, weights: Vector3) {
  return tri.a
    .clone()
    .multiplyScalar(weights.x)
    .addScaledVector(tri.b, weights.y)
    .addScaledVector(tri.c, weights.z)
}
export function contactCheck(
  tris: Mesh,
  sample: (t: number) => Pose,
  offset: (i: number, t: number) => number,
  t: number,
  limits: number[],
) {
  const here = faces(sample(t), tris)
  const nearby = limits.map((time) => ({ time, pose: faces(sample(time), tris) }))
  const errors: { i: number; j: number; time: number; reason: string }[] = []
  let contacts = 0,
    separations = 0
  for (let i = 1; i < here.length; i++) {
    const { tri: a, normal: n } = here[i]
    for (let j = 0; j < i; j++) {
      const { tri: b, normal: m } = here[j]
      if (Math.abs(n.dot(m)) < 1 - 1e-12) continue
      if ([b.a, b.b, b.c].some((p) => Math.abs(p.dot(n) - a.a.dot(n)) > 1e-7)) continue
      const pt = overlap(a, b, m)
      if (!pt) continue
      contacts++
      const dir = Math.sign(offset(i, t) - offset(j, t) * Math.sign(n.dot(m)))
      if (!dir) errors.push({ i, j, time: t, reason: 'ambiguous stack' })
      const ai = a.getBarycoord(pt, new Vector3())!,
        bj = b.getBarycoord(pt, new Vector3())!
      for (const { time, pose } of nearby) {
        const u = pose[i],
          v = pose[j]
        const dist = apply(u.tri, ai).sub(apply(v.tri, bj)).dot(u.normal)
        if (Math.abs(dist) > 1e-8) {
          // Direct evidence: just before or after contact one piece is free.
          separations++
          if (dir * dist < 0) errors.push({ i, j, time, reason: 'wrong approach side' })
        } else if (Math.abs(u.normal.dot(v.normal)) > 1 - 1e-12) {
          // Both pieces moved together. Their material order must persist.
          const rank = offset(i, time) - offset(j, time) * Math.sign(u.normal.dot(v.normal))
          if (dir * rank <= 0) errors.push({ i, j, time, reason: 'stack swapped while touching' })
        }
      }
    }
  }
  return { contacts, separations, errors }
}

// Cut the paper perpendicular to a seam. A joined pair of paper faces
// becomes two rays. For another pair sharing a nonzero length of this
// seam, alternating endpoints around a small circle imply interleaving.
// In the flat limit the signed layer rank resolves coincident directions.
type Ray = { dir: Vector3; rank: number; pair: number }
function interleave(axis: Vector3, rays: Ray[]) {
  const start = rays[0].dir
  const tangent = axis.clone().cross(start)
  const ordered = rays
    .map(({ dir, rank, pair }) => {
      let angle = Math.atan2(dir.dot(tangent), dir.dot(start))
      if (Math.abs(angle) < 1e-9) angle = 0
      if (angle < 0) angle += 2 * Math.PI
      return { angle, rank, pair }
    })
    .sort((a, b) => (Math.abs(a.angle - b.angle) < 1e-9 ? a.rank - b.rank : a.angle - b.angle))
  return ordered[0].pair !== ordered[1].pair && ordered[0].pair === ordered[2].pair
}
export function hingeCheck(tris: Mesh, pose: Pose, offset: (i: number) => number) {
  const mesh = faces(pose, tris)
  const shared = new Map<string, { a: number; b: number; adj: number[] }>()
  tris.forEach(({ ids }, i) =>
    ids.forEach((a, k) => {
      const b = ids[(k + 1) % 3],
        key = [Math.min(a, b), Math.max(a, b)].join(',')
      const edge = shared.get(key) ?? { a, b, adj: [] }
      edge.adj.push(i)
      shared.set(key, edge)
    }),
  )
  const joints = [...shared.values()].filter((e) => e.adj.length === 2)
  const errors: { i: number; j: number; k: number; l?: number; reason: string }[] = []
  let checks = 0
  const tol = 1e-7
  for (const {
    a,
    b,
    adj: [i, j],
  } of joints) {
    const axis = pose[b].clone().sub(pose[a]),
      len = axis.length()
    axis.normalize()
    const coordinate = (v: number, d: Vector3) => pose[v].dot(d) - pose[a].dot(d)
    const onAxis = (v: number) => pose[v].clone().sub(pose[a]).cross(axis).length() < tol
    const spans = (ends: number[]) =>
      Math.min(len, Math.max(...ends)) - Math.max(0, Math.min(...ends)) > tol
    // n × axis points inward when the oriented half-edge follows axis.
    // For a reversed half-edge both the ray and the layer order reverse.
    const ray = (k: number, sign: number, pair: number): Ray => ({
      dir: mesh[k].normal.clone().cross(axis).normalize().multiplyScalar(sign),
      rank: offset(k) * sign,
      pair,
    })
    const first = ray(i, 1, 0),
      second = ray(j, -1, 0)
    for (let k = 0; k < mesh.length; k++) {
      const { ids } = tris[k],
        n = mesh[k].normal
      if (Math.abs(n.dot(axis)) * len > tol || Math.abs(coordinate(ids[0], n)) > tol) continue
      // A triangle with the seam running through its interior is a
      // straight pair of rays, regardless of the other pair's angle.
      const side = n.clone().cross(axis)
      const y = ids.map((v) => coordinate(v, side))
      if (Math.min(...y) >= -tol || Math.max(...y) <= tol) continue
      const ends: number[] = []
      for (let q = 0; q < 3; q++) {
        const r = (q + 1) % 3,
          x = coordinate(ids[q], axis)
        if (y[q] === 0) ends.push(x)
        else if (y[q] * y[r] < 0)
          ends.push(x + (y[q] * (coordinate(ids[r], axis) - x)) / (y[q] - y[r]))
      }
      if (!spans(ends)) continue
      checks++
      if (interleave(axis, [first, second, ray(k, 1, 1), ray(k, -1, 1)]))
        errors.push({ i, j, k, reason: 'seam crosses intact face' })
    }
    for (const {
      a: c,
      b: d,
      adj: [k, l],
    } of joints) {
      if (a === c && b === d) continue
      if (!onAxis(c) || !onAxis(d)) continue
      const x = coordinate(c, axis),
        y = coordinate(d, axis)
      if (!spans([x, y])) continue
      const sign = Math.sign(y - x)
      checks++
      if (interleave(axis, [first, second, ray(k, sign, 1), ray(l, -sign, 1)]))
        errors.push({ i, j, k, l, reason: 'interleaved seams' })
    }
  }
  return { checks, errors }
}
