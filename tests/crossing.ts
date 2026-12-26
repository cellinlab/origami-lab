import { Vector3 } from 'three'
type Pose = Vector3[]

// Two triangles can cross transversely only if each straddles the plane
// of the other, with overlapping open intervals on the line of intersection.
// Coplanar stacks and tangencies are allowed in a zero-thickness sheet.
const tol = 1e-7
function plane([a, b, c]: Vector3[]) {
  const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
  return { a, b, c, n, d: n.dot(a), lo: a.clone().min(b).min(c), hi: a.clone().max(b).max(c) }
}
type Face = ReturnType<typeof plane>
function cut(u: Face, v: Face) {
  const a = u.a.dot(v.n) - v.d,
    b = u.b.dot(v.n) - v.d,
    c = u.c.dot(v.n) - v.d
  if (Math.min(a, b, c) >= -tol || Math.max(a, b, c) <= tol) return
  return [a, b, c]
}
function interval(u: Face, dist: number[], line: Vector3) {
  const ends: number[] = []
  const points = [u.a, u.b, u.c]
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3,
      a = dist[i],
      b = dist[j]
    if (a === 0) ends.push(points[i].dot(line))
    else if (a * b < 0) ends.push((b * points[i].dot(line) - a * points[j].dot(line)) / (b - a))
  }
  return [Math.min(...ends), Math.max(...ends)]
}
export function crosses(u: Face, v: Face) {
  if (
    u.lo.x > v.hi.x + tol ||
    u.hi.x < v.lo.x - tol ||
    u.lo.y > v.hi.y + tol ||
    u.hi.y < v.lo.y - tol ||
    u.lo.z > v.hi.z + tol ||
    u.hi.z < v.lo.z - tol
  )
    return false
  const a = cut(u, v)
  if (!a) return false
  const b = cut(v, u)
  if (!b) return false
  const line = u.n.clone().cross(v.n).normalize()
  const [l, r] = interval(u, a, line),
    [m, n] = interval(v, b, line)
  return Math.min(r, n) - Math.max(l, m) > tol
}
export function intersects(a: Pose, b: Pose) {
  return crosses(plane(a), plane(b))
}
export function collisions(points: Pose, triangles: { ids: number[] }[]) {
  const faces = triangles.map(({ ids }) => plane(ids.map((id) => points[id])))
  const pairs: number[][] = []
  for (let i = 1; i < faces.length; i++)
    for (let j = 0; j < i; j++) if (crosses(faces[i], faces[j])) pairs.push([i, j])
  return pairs
}
