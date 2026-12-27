import { landing, lipOffset, rimBinding, type ReversePath } from '../src/line/reversePath.ts'
import { rig } from '../src/line/turnover.ts'
import { indices, vertices } from '../src/line/skins.ts'
import { strict as assert } from 'node:assert'
const N = 225 ** 2
type P = { x: number; y: number }
const sub = (a: P, b: P) => ({ x: a.x - b.x, y: a.y - b.y })
const det = (a: P, b: P) => a.x * b.y - a.y * b.x
const area = (a: P, b: P, c: P) => det(sub(b, a), sub(c, a))
// Any strict separating direction for all six vertices works. Using only
// these directions is conservative, including when the footprint moves.
function outside(p: P[], radius: number) {
  for (let i = 0; i < p.length; i++) {
    const a = p[i]
    if (Math.hypot(a.x, a.y) <= radius) return false
    if (p.every((q) => a.x * q.x + a.y * q.y > radius * Math.hypot(a.x, a.y))) return true
    for (let j = 0; j < i; j++) {
      const u = sub(p[j], a),
        h = radius * Math.hypot(u.x, u.y)
      if (p.every((q) => det(q, u) > h) || p.every((q) => det(q, u) < -h)) return true
    }
  }
  return false
}
// For each of the two skins a boundary cannot enter the disk and every
// overlapping projected triangle keeps its orientation. A single generic
// ray at the start therefore fixes multiplicity on the entire space-time disk.
export function disk(
  tri: ArrayLike<number>,
  a: Float64Array,
  b: Float64Array,
  y: number,
  z: number,
  r: number,
) {
  const hits = [0, 0],
    q = { x: 0.131097, y: 0.0478 }
  let touched = 0
  for (let j = 0; j < tri.length; j += 3) {
    const l = tri[j],
      m = tri[j + 1],
      n = tri[j + 2]
    if (
      Math.min(a[3 * l], a[3 * m], a[3 * n], b[3 * l], b[3 * m], b[3 * n]) > r ||
      Math.max(a[3 * l], a[3 * m], a[3 * n], b[3 * l], b[3 * m], b[3 * n]) < -r ||
      Math.min(
        a[3 * l + 1] - y,
        a[3 * m + 1] - y,
        a[3 * n + 1] - y,
        b[3 * l + 1] - z,
        b[3 * m + 1] - z,
        b[3 * n + 1] - z,
      ) > r ||
      Math.max(
        a[3 * l + 1] - y,
        a[3 * m + 1] - y,
        a[3 * n + 1] - y,
        b[3 * l + 1] - z,
        b[3 * m + 1] - z,
        b[3 * n + 1] - z,
      ) < -r
    )
      continue
    const at = (x: Float64Array, v: number) =>
      [l, m, n].map((i) => ({ x: -x[3 * i], y: x[3 * i + 1] - v }))
    const p = at(a, y),
      s = at(b, z)
    if (outside([...p, ...s], r + 1e-8)) continue
    const side = l < N ? 0 : 1
    for (const i of [l, m, n]) {
      if (Number(i >= N) !== side) throw Error('free edge in disk')
      if ((i % 225) + Math.floor((i % N) / 225) < 380) throw Error('another page in disk')
    }
    const sign = side ? -1 : 1
    const A = sign * area(p[0], p[1], p[2]),
      C = sign * area(s[0], s[1], s[2])
    const B =
      (sign * (det(sub(p[1], p[0]), sub(s[2], s[0])) + det(sub(s[1], s[0]), sub(p[2], p[0])))) / 2
    if (Math.min(A, B, C) <= 1e-8) throw Error('nonregular projection ' + [A, B, C, l, m, n])
    const h = p.map((v, k) => sign * area(q, v, p[(k + 1) % 3]))
    if (Math.min(...h) > -1e-10) {
      if (Math.min(...h) <= 1e-10) throw Error('ambiguous ray')
      hits[side]++
    }
    touched++
  }
  assert.deepEqual(hits, [1, 1])
  return touched
}
export function checkContact(path: ReversePath) {
  const tri = indices().all.array
  let a = vertices(path.poles(0)),
    cy = path.pose(0).upper.y
  const bind = rimBinding(a, tri, cy)
  const front = disk(tri, a, a, rig.frontY, rig.frontY, 4)
  const motion: number[] = [],
    travel: number[] = []
  let touched = 0
  const track = []
  for (let k = 0; k <= path.count; k++) {
    const p = path.pose(k),
      b = vertices(path.poles(k))
    if (k) touched += disk(tri, a, b, cy, p.upper.y, 4.2)
    const rim = bind(b)
    rim.forEach((v, j) => {
      const u = (j * Math.PI * 2) / rim.length
      const offset = Math.hypot(v.x - 4 * Math.cos(u), v.y - p.upper.y - 4 * Math.sin(u))
      const h = v.z - p.upper.z + lipOffset
      assert.ok(h > 0 && h < 2.25 && offset < 0.2)
      motion.push(offset)
      travel.push(h)
    })
    track.push({ k: k + landing, ...p, rim })
    a = b
    cy = p.upper.y
  }
  return {
    front,
    touched,
    min: Math.min(...travel),
    max: Math.max(...travel),
    drift: Math.max(...motion),
    track,
  }
}
