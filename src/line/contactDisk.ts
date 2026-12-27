// A vertical suction head needs an unobstructed approach to the WHOLE
// material disk. Cover the disk with complete triangles of the top skin.
// This tests exposure, not deformation or leak-tightness of the bellows.
import { Triangle, Vector3 as V } from 'three'
import { indices } from './skins.ts'
import { sites } from './preformMap.ts'
import type { FormSheet } from './preformSheet.ts'

type Face = number[]
type Span = { ids: Face; a: V[]; b: V[] }
const eps = 1e-10
const mid = (s: Span) => s.a.map((p, i) => p.clone().lerp(s.b[i], 0.5))
const span = (ids: Face, a: Float64Array, b: Float64Array): Span => ({
  ids,
  a: ids.map((i) => new V().fromArray(a, i * 3)),
  b: ids.map((i) => new V().fromArray(b, i * 3)),
})
function cross(a: V, b: V, c: V) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}
// Three quadratic Bernstein coefficients of the projected signed area.
function positive(p: Span, i = 0, j = 1, k = 2) {
  const a = cross(p.a[i], p.a[j], p.a[k]),
    b = cross(p.b[i], p.b[j], p.b[k])
  const m = mid(p)
  return Math.min(a, b, 2 * cross(m[i], m[j], m[k]) - (a + b) * 0.5) > eps
}
function beyondEdge(p: Span, q: Span) {
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3
    if (
      q.ids.every(
        (id, k) =>
          id === p.ids[i] ||
          id === p.ids[j] ||
          positive({
            ids: [],
            a: [p.a[j], p.a[i], q.a[k]],
            b: [p.b[j], p.b[i], q.b[k]],
          }),
      )
    )
      return true
  }
  return false
}
const delta = (a: V, b: V) => a.clone().sub(b)
const sides = (p: V[]) => p.map((a, i) => delta(p[(i + 1) % 3], a))
export function visibleDiskFace(p: Span, q: Span, depth = 0): boolean {
  if (beyondEdge(p, q) || (positive(q) && beyondEdge(q, p))) return true
  // A fixed separating direction at the midpoint is merely a candidate.
  // Require a nonnegative Z component, then prove the relative gap for
  // every vertex pair at both ends. Each such gap is affine in time.
  const a = mid(p),
    b = mid(q),
    u = sides(a),
    v = sides(b)
  function separates(axis: V) {
    if (axis.z < 0) axis.negate()
    if (axis.lengthSq() < eps) return false
    axis.normalize()
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        if (p.ids[i] === q.ids[j]) continue
        if (
          axis.dot(p.a[i]) - axis.dot(q.a[j]) <= eps ||
          axis.dot(p.b[i]) - axis.dot(q.b[j]) <= eps
        )
          return false
      }
    return true
  }
  if (separates(u[0].clone().cross(u[1])) || separates(v[0].clone().cross(v[1]))) return true
  for (const r of u) for (const s of v) if (separates(r.clone().cross(s))) return true
  if (depth === 6) return false
  return (
    visibleDiskFace({ ...p, b: a }, { ...q, b: b }, depth + 1) &&
    visibleDiskFace({ ...p, a }, { ...q, a: b }, depth + 1)
  )
}
function patch(ids: Uint32Array | ArrayLike<number>, site: readonly number[]) {
  const [x, y, r] = site,
    unit = 150 / (224 * Math.SQRT2),
    center = new V(x, y, 0)
  const uv = (k: number) =>
    new V(
      ((k % 225) - Math.floor(k / 225)) * unit,
      ((k % 225) + Math.floor(k / 225) - 224) * unit,
      0,
    )
  const list: Face[] = []
  for (let i = 0; i < ids.length; i += 3) {
    if (ids[i] >= 225 ** 2 || ids[i + 1] >= 225 ** 2 || ids[i + 2] >= 225 ** 2) continue
    const a = uv(ids[i])
    if (a.distanceTo(center) > r + 1) continue
    const t = new Triangle(a, uv(ids[i + 1]), uv(ids[i + 2]))
    if (t.closestPointToPoint(center, new V()).distanceTo(center) <= r + eps)
      list.push([ids[i], ids[i + 1], ids[i + 2]])
  }
  if (!list.length || Math.abs(x) + Math.abs(y) + Math.SQRT2 * r >= 75 * Math.SQRT2)
    throw Error('disk outside paper')
  return list
}
const bounds = (p: Span) => {
  const x = p.a.concat(p.b)
  return [
    Math.min(...x.map((v) => v.x)),
    Math.max(...x.map((v) => v.x)),
    Math.min(...x.map((v) => v.y)),
    Math.max(...x.map((v) => v.y)),
    Math.min(...x.map((v) => v.z)),
  ]
}
export function diskAudit(
  sheet: FormSheet,
  targets: readonly (readonly number[])[] = [sites.right, sites.left],
  gpu = false,
) {
  const faces = indices().all.array
  let pairs = 0,
    patches = 0
  const skin = (k: number) => (gpu ? Float64Array.from(sheet.skin(k), Math.fround) : sheet.skin(k))
  const disks = targets.map((target) => patch(faces, target))
  let a = skin(0)
  for (let k = 1; k <= sheet.peak; k++) {
    const b = skin(k)
    for (const ids of disks) {
      const group = ids.map((f) => {
        const s = span(f, a, b)
        if (!positive(s)) throw Error('disk turned away at ' + k + ' face ' + s.ids)
        patches++
        return { s, box: bounds(s) }
      })
      const ext = [0, 1, 2, 3, 4].map((i) =>
        (i % 2 ? Math.max : Math.min)(...group.map((e) => e.box[i])),
      )
      for (let j = 0; j < faces.length; j += 3) {
        const u = 3 * faces[j],
          v = 3 * faces[j + 1],
          w = 3 * faces[j + 2]
        const x = Math.min(a[u], a[v], a[w], b[u], b[v], b[w]),
          X = Math.max(a[u], a[v], a[w], b[u], b[v], b[w])
        if (x > ext[1] + eps || X < ext[0] - eps) continue
        const y = Math.min(a[u + 1], a[v + 1], a[w + 1], b[u + 1], b[v + 1], b[w + 1]),
          Y = Math.max(a[u + 1], a[v + 1], a[w + 1], b[u + 1], b[v + 1], b[w + 1])
        const Z = Math.max(a[u + 2], a[v + 2], a[w + 2], b[u + 2], b[v + 2], b[w + 2])
        if (y > ext[3] + eps || Y < ext[2] - eps || Z < ext[4] - eps) continue
        const q = span([u / 3, v / 3, w / 3], a, b)
        for (const { s, box } of group) {
          if (
            x > box[1] + eps ||
            X < box[0] - eps ||
            y > box[3] + eps ||
            Y < box[2] - eps ||
            Z < box[4] - eps ||
            s.ids.every((id, i) => id === q.ids[i])
          )
            continue
          pairs++
          if (!visibleDiskFace(s, q))
            throw Error('disk obstructed at ' + k + ' target ' + s.ids + ' vs ' + q.ids)
        }
      }
    }
    a = b
  }
  return { faces: disks.map((v) => v.length), pairs, patches }
}
