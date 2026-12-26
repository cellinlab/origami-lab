import { Vector3 } from 'three'
import { triangles } from '../models/crane/pattern.ts'

// Clip the complete vertical line against the five half-spaces of a
// triangular prism. Faces are extruded along their individual unit normals.
// A tilted face can occupy much more than d along Z. Clip at side planes too.
export function slab(a: Vector3, b: Vector3, c: Vector3, x: number, y: number, d: number) {
  if (!(d > 0 && Number.isFinite(d + x + y))) throw RangeError('invalid section')
  const origin = new Vector3(x, y, 0)
  const n = b.clone().sub(a).cross(c.clone().sub(a))
  if (!Number.isFinite(n.lengthSq()) || n.lengthSq() <= 1e-20)
    throw RangeError('degenerate triangle')
  n.normalize()
  let lo = -Infinity,
    hi = Infinity
  function clip(point: Vector3, normal: Vector3, pad = 0) {
    // dot(normal,origin + z*axis - point) >= -pad
    const rhs = normal.dot(point.clone().sub(origin)) - pad
    if (Math.abs(normal.z) < 1e-13) {
      if (rhs > 1e-10) lo = Infinity
    } else if (normal.z > 0) lo = Math.max(lo, rhs / normal.z)
    else hi = Math.min(hi, rhs / normal.z)
  }
  clip(a, n, d / 2)
  clip(a, n.clone().negate(), d / 2)
  for (const [u, v] of [
    [a, b],
    [b, c],
    [c, a],
  ])
    clip(u, n.clone().cross(v.clone().sub(u)).normalize())
  if (hi - lo > 1e-10) return { lo, hi }
}

// This checks a sharp, independently thickened mesh. At a common crease
// a physical sheet must have a joined bend instead of interpenetrating
// rectangular ends. This deliberately reports that unresolved volume.
export function solidSection(p: Vector3[], x: number, y: number, d: number) {
  const pieces = triangles
    .flatMap(({ ids }, index) => {
      const [a, b, c] = ids.map((i) => p[i])
      const span = slab(a, b, c, x, y, d)
      return span ? [{ ...span, index, ids }] : []
    })
    .sort((a, b) => b.hi - a.hi)
  const pairs = pieces.flatMap((a, i) =>
    pieces.slice(i + 1).map((b) => {
      const gap = Math.max(a.lo, b.lo) - Math.min(a.hi, b.hi)
      return { a, b, gap, shared: a.ids.filter((k) => b.ids.includes(k)) }
    }),
  )
  const overlaps = pairs.filter((r) => r.gap < -1e-8)
  const closest = pairs.reduce<(typeof pairs)[number] | undefined>(
    (r, t) => (!r || t.gap < r.gap ? t : r),
    undefined,
  )
  return { pieces, overlaps, closest }
}

// The ray location is fixed in the lab frame, even when creases migrate.
// Distinguish shared-edge corners from overlap further into a vertex fan.
export function sectionMap(p: Vector3[], x: number, y: number, d: number) {
  const size = 21
  const cells = Array.from({ length: size * size }, (_, index) => {
    const dx = (index % size) - 10,
      dy = 10 - Math.floor(index / size)
    const { overlaps, pieces, closest } = solidSection(p, x + dx / 10, y + dy / 10, d)
    return {
      dx,
      dy,
      count: pieces.length,
      closest,
      corner: overlaps.some((r) => r.shared.length === 2),
      other: overlaps.some((r) => r.shared.length !== 2),
    }
  })
  return {
    cells,
    size,
    hit: cells.filter((r) => r.corner || r.other).length,
    other: cells.filter((r) => r.other).length,
    covered: cells.filter((r) => r.count > 1).length,
  }
}
