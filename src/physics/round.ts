import { Vector3 } from 'three'
import { makeTrack, type Track } from './path.ts'
import type { Sheet } from './body.ts'

type Tri = Sheet['faces'][number]
export type Plan = { inset: [number, number][]; bends: [number, number, number][] }
const half = 0.0355
// Clearance for linear interpolation between the saved poses. This is
// checked against the full swept gauge bound in physics/body/audit.cpp.
const gauge = half * 1.008
const sub = (a: Vector3, b: Vector3) => a.clone().sub(b)
export function normal([i, j, k]: Tri, p: Vector3[]) {
  return sub(p[j], p[i]).cross(sub(p[k], p[i])).normalize()
}
export function incircle(f: Tri, u: Vector3[]) {
  const [a, b, c] = f.map((i) => u[i])
  const lengths = [b.distanceTo(c), c.distanceTo(a), a.distanceTo(b)]
  const sum = lengths[0] + lengths[1] + lengths[2]
  return { weights: lengths.map((v) => v / sum), radius: sub(b, a).cross(sub(c, a)).length() / sum }
}
function inset({ u, seed, faces }: Sheet, [index, width]: Plan['inset'][number]) {
  const f = faces[index],
    { weights, radius } = incircle(f, u)
  if (!(width > 0 && width < radius)) throw Error('invalid inset')
  const t = width / radius
  function points(p: Vector3[]) {
    const center = f.reduce((v, k, r) => v.addScaledVector(p[k], weights[r]), new Vector3())
    return f.map((i) => p[i].clone().lerp(center, t))
  }
  const id = u.length
  u.push(...points(u))
  seed.push(...points(seed))
  const tris: Tri[] = [[id, id + 1, id + 2]]
  for (let r = 0; r < 3; r++) {
    const s = (r + 1) % 3,
      i = f[r],
      j = f[s],
      a = id + r,
      b = id + s
    if (u[i].distanceToSquared(u[b]) < u[j].distanceToSquared(u[a])) tris.push([i, j, b], [i, b, a])
    else tris.push([i, j, a], [a, j, b])
  }
  return {
    parents: [index],
    tris,
    update(x: Vector3[], d: Vector3[]) {
      x.push(...points(x))
      const v = normal(f, x).multiplyScalar(gauge)
      d.push(v, v, v)
    },
  }
}
// Reference derivative into the half plane of k, normal to edge ij.
// Keep these same barycentric weights in all spatial configurations.
export function side(i: number, j: number, k: number, u: Vector3[]) {
  const e = sub(u[j], u[i]),
    p = sub(u[k], u[i]),
    s = p.dot(e) / e.lengthSq()
  const h = p.addScaledVector(e, -s).length()
  return {
    limit: h / (1 + 2 * Math.abs(s - 0.5)),
    dir: (x: Vector3[]) => sub(x[k], x[i]).addScaledVector(sub(x[j], x[i]), -s).divideScalar(h),
  }
}
export function arcCoefficients(z: number, phi: number) {
  if (phi < 1e-7) return [z, (1 + z * z) / 2]
  const s = Math.sin(phi)
  // Avoid loss of significance in 1 - cos(phi)*cos(z*phi).
  return [
    Math.sin(z * phi) / s,
    (Math.sin(0.5 * phi * (1 + z)) ** 2 + Math.sin(0.5 * phi * (1 - z)) ** 2) / (s * s),
  ]
}
function bend({ u, seed, faces }: Sheet, [a, b, width]: Plan['bends'][number]) {
  const f = faces[a],
    g = faces[b]
  const o = f.findIndex((i) => !g.includes(i))
  const i = f[(o + 1) % 3],
    j = f[(o + 2) % 3],
    k = f[o],
    l = g.find((n) => !f.includes(n))!
  const left = side(i, j, k, u),
    right = side(i, j, l, u)
  if (!(width > 0 && width < Math.min(left.limit, right.limit))) throw Error('invalid tangent')
  const start = u.length,
    end = start + 6
  const center = (p: Vector3[]) => p[i].clone().lerp(p[j], 0.5)
  const tris: Tri[] = [
    [i, start, k],
    [start, j, k],
    [j, end, l],
    [end, i, l],
  ]
  for (let r = start; r < end; r++) tris.push([i, r + 1, r], [j, r, r + 1])
  for (const p of [u, seed]) {
    for (let r = -3; r <= 3; r++)
      p.push(center(p).addScaledVector((r < 0 ? left : right).dir(p), (width * Math.abs(r)) / 3))
  }
  return {
    parents: [a, b],
    tris,
    update(x: Vector3[], d: Vector3[]) {
      const phi = 0.5 * normal(f, x).angleTo(normal(g, x))
      const l = left.dir(x),
        r = right.dir(x),
        along = sub(r, l).multiplyScalar(0.5 * width),
        bisector = r.add(l).multiplyScalar(0.5 * width)
      const normals: Vector3[][] = Array.from({ length: 7 }, () => [])
      for (let m = -3; m <= 3; m++) {
        const [v, h] = arcCoefficients(m / 3, phi)
        x.push(center(x).addScaledVector(along, v).addScaledVector(bisector, h))
      }
      for (const t of tris) {
        const n = normal(t, x)
        for (const m of t) if (m >= start) normals[m - start].push(n)
      }
      for (const ns of normals) {
        const v = ns.reduce((a, b) => a.add(b), new Vector3()).normalize()
        const projection = Math.min(...ns.map((n) => n.dot(v)))
        if (!(projection > 0)) throw Error('reversed fan')
        d.push(v.multiplyScalar(gauge / projection))
      }
    },
  }
}
export function shape(base: Sheet, plan: Plan) {
  const grid = { ...base, u: base.u.slice(), seed: base.seed.slice() }
  const patches = [
    ...plan.bends.map((p) => bend(grid, p)),
    ...plan.inset.map((p) => inset(grid, p)),
  ]
  const removed = new Set<number>()
  for (const { parents } of patches)
    for (const parent of parents) {
      if (removed.has(parent)) throw Error('patch overlap')
      removed.add(parent)
    }
  const faces = base.faces.filter((_, i) => !removed.has(i))
  const start = faces.length
  for (const p of patches) faces.push(...p.tris)
  const count = grid.u.length
  function apply(original: Sheet): Sheet {
    const x = original.x.slice(),
      d = original.d.slice()
    for (const p of patches) p.update(x, d)
    if (x.length !== count || d.length !== count) throw Error('missing patch')
    return { ...grid, count, faces, x, d }
  }
  return { patches, apply, start }
}
function applyPlan(source: Track, plan: Plan) {
  const { pivot, count } = source
  const mesh = shape(source.frame(pivot), plan)
  const base = mesh.apply(source.frame(pivot))
  const series = Array.from({ length: count }, (_, k) => {
    const { x, d, count: n } = k === pivot ? base : mesh.apply(source.frame(k))
    const a = new Float64Array(6 * n)
    for (let i = 0; i < n; i++) {
      x[i].toArray(a, 3 * i)
      d[i].toArray(a, 3 * (i + n))
    }
    return a
  })
  return { ...makeTrack(base, series, pivot), first: mesh.start }
}

// Indices in inset refer to the mesh *after* inserting bends. The
// triangular fans remain intact so their boundaries can be inspected.
export function refine(source: Track, plan: Plan) {
  const curved = applyPlan(source, { bends: plan.bends, inset: [] })
  const insetIds = new Set(plan.inset.map(([i]) => i))
  const bands: number[] = []
  let index = 0
  for (let i = 0; i < curved.frame(curved.pivot).faces.length; i++) {
    if (insetIds.has(i)) continue
    if (i >= curved.first && (i - curved.first) % 16 >= 4) bands.push(index)
    index++
  }
  const track = applyPlan(curved, { inset: plan.inset, bends: [] })
  return { ...track, bands }
}
