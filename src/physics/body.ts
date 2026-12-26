import { Vector3 } from 'three'
export type Step = 9 | 17
export const station = { 9: [-7.1, 23.8], 17: [-41.98, 57.03] } as const
type Triple = [number, number, number]
export function decode(data: ArrayBuffer) {
  const buf = new DataView(data)
  const count = buf.getUint32(0, true),
    m = buf.getUint32(4, true)
  if (count < 3 || m < 1 || data.byteLength !== 8 + m * 12 + count * 96)
    throw Error('body dimensions')
  const faces: Triple[] = []
  const index = new Uint32Array(data, 8, m * 3)
  for (let i = 0; i < index.length; i += 3) {
    const tri: Triple = [index[i], index[i + 1], index[i + 2]]
    if (tri.some((k) => k >= count)) throw Error('body index')
    faces.push(tri)
  }
  const read = (block: number) =>
    Array.from({ length: count }, (_, i) => {
      const j = 8 + m * 12 + (block * count + i) * 24
      const v = new Vector3(
        buf.getFloat64(j, true),
        buf.getFloat64(j + 8, true),
        buf.getFloat64(j + 16, true),
      )
      if (!Number.isFinite(v.lengthSq())) throw Error('body coordinate')
      return v
    })
  return { faces, count, u: read(0), seed: read(1), x: read(2), d: read(3) }
}
export type Sheet = ReturnType<typeof decode>
export function bodyMotion(a: Sheet, b: Sheet) {
  const { count: n, faces } = a
  if (
    n !== b.count ||
    faces.length !== b.faces.length ||
    faces.some((f, k) => f.some((v, i) => v !== b.faces[k][i]))
  )
    throw Error('body connectivity')
  const edges = new Map<number, [number, number]>()
  const skin: Triple[] = []
  for (const [i, j, k] of faces) {
    skin.push([i, j, k], [k + n, j + n, i + n])
    for (const [u, v] of [
      [i, j],
      [j, k],
      [k, i],
    ]) {
      const key = Math.min(u, v) * n + Math.max(u, v)
      if (!edges.delete(key)) edges.set(key, [u, v])
    }
  }
  for (const [i, j] of edges.values()) {
    if (i < j) skin.push([i, j + n, j], [i, i + n, j + n])
    else skin.push([i, i + n, j], [i + n, j + n, j])
  }
  const travel = a.x.map((v, i) => v.distanceTo(b.x[i]))
  function sample(t: number) {
    if (!(t >= 0 && t <= 1)) throw RangeError('body fraction')
    const p: Vector3[] = new Array(2 * n)
    const u: Vector3[] = []
    for (let i = 0; i < n; i++) {
      const x = a.x[i].clone().lerp(b.x[i], t),
        d = a.d[i].clone().lerp(b.d[i], t)
      p[i] = x.clone().add(d)
      p[n + i] = x.sub(d)
      u.push(a.u[i].clone().lerp(b.u[i], t))
    }
    return { p, u }
  }
  return { n, skin, travel, sample, faces }
}
export type Motion = ReturnType<typeof bodyMotion>

// Clip the actual closed boundary along a line parallel to Z. Sorted hits
// alternate entry and exit. Side walls participate at the free edges too.
export function measure(p: Vector3[], skin: Triple[], x: number, y: number) {
  const z: number[] = []
  for (const [i, j, k] of skin) {
    const a = p[i],
      b = p[j],
      c = p[k]
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 1e-13) continue
    const v = ((x - a.x) * cy - (y - a.y) * cx) / det,
      w = (bx * (y - a.y) - by * (x - a.x)) / det
    if (v >= -1e-10 && w >= -1e-10 && v + w <= 1 + 1e-10)
      z.push(a.z + v * (b.z - a.z) + w * (c.z - a.z))
  }
  const cuts = z.sort((a, b) => b - a).filter((v, i) => !i || Math.abs(z[i - 1] - v) > 1e-7)
  if (cuts.length % 2) throw Error('ambiguous measurement')
  const gaps = cuts.flatMap((v, i) => (i % 2 === 0 && i > 0 ? [cuts[i - 1] - v] : []))
  return { cuts, gaps }
}

// Extremal singular values on one physical skin, referenced to material XY.
export function distortion(p: Vector3[], u: Vector3[], face: Triple, offset: number) {
  const [i, j, k] = face
  const a = u[j].x - u[i].x,
    b = u[k].x - u[i].x,
    c = u[j].y - u[i].y,
    d = u[k].y - u[i].y
  const den = a * d - b * c
  if (!(den > 0)) throw Error('invalid material map')
  const i0 = p[i + offset],
    q = p[j + offset].clone().sub(i0),
    r = p[k + offset].clone().sub(i0)
  const x = q.clone().multiplyScalar(d).addScaledVector(r, -c).divideScalar(den)
  const y = r.multiplyScalar(a).addScaledVector(q, -b).divideScalar(den)
  const mid = (x.lengthSq() + y.lengthSq()) / 2,
    rad = Math.hypot((x.lengthSq() - y.lengthSq()) / 2, x.dot(y))
  return Math.max(1 - Math.sqrt(Math.max(0, mid - rad)), Math.sqrt(mid + rad) - 1)
}

// A real planar cut for the viewer. Every prism shares its side diagonals
// with its neighbors, as in physics/body/body.h. Intersect each tetrahedron
// separately so the exposed surface has the actual width of the solid.
export function slice(p: Vector3[], motion: Motion, y: number) {
  const triangles: number[] = []
  const { n } = motion
  function tetra(a: number, b: number, c: number, d: number) {
    const side = [a, b, c, d].filter((i) => p[i].y >= y)
    if (!side.length || side.length === 4) return
    const other = [a, b, c, d].filter((i) => p[i].y < y)
    const at = (i: number, j: number) => p[i].clone().lerp(p[j], (y - p[i].y) / (p[j].y - p[i].y))
    const add = (a: Vector3, b: Vector3, c: Vector3) =>
      triangles.push(a.x, y, a.z, b.x, y, b.z, c.x, y, c.z)
    if (side.length === 2) {
      const [i, j] = side,
        [k, l] = other
      const A = at(i, k),
        B = at(i, l),
        C = at(j, k),
        D = at(j, l)
      add(A, B, C)
      add(B, D, C)
    } else {
      const [[i], [j, k, l]] = side.length === 1 ? [side, other] : [other, side]
      add(at(i, j), at(i, k), at(i, l))
    }
  }
  for (const f of motion.faces) {
    const [a, b, c] = [...f].sort((a, b) => a - b)
    if (
      [a, b, c, a + n, b + n, c + n].every((i) => p[i].y >= y) ||
      [a, b, c, a + n, b + n, c + n].every((i) => p[i].y < y)
    )
      continue
    tetra(a, b, c, c + n)
    tetra(a, b, c + n, b + n)
    tetra(a, b + n, c + n, a + n)
  }
  return triangles
}
