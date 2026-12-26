import { material, mm, triangles } from '../models/crane/pattern.ts'
import { arcPoint } from './section.ts'
import type { probe } from './section.ts'

type Witness = NonNullable<ReturnType<typeof probe>>
type XY = [number, number]
type Band = { length: number; sides: XY[][]; edge: number[] }

// u is distance along the original crease, v is unsigned distance into
// either convex panel. A fan edge inside a panel is not a crease.
function panels(i: number, j: number): Band {
  const edge = material[j].clone().sub(material[i])
  const length = mm * edge.length()
  edge.normalize()
  const adjacent = triangles.filter((t) => t.ids.includes(i) && t.ids.includes(j))
  if (adjacent.length !== 2) throw Error('expected an interior crease')
  const sides = adjacent.map(({ face }) => {
    const p = face.points.map(({ uv }) => {
      // Preserve exact endpoints on the hinge despite changes of basis.
      if (uv.distanceToSquared(material[i]) < 1e-20) return [0, 0] as XY
      if (uv.distanceToSquared(material[j]) < 1e-20) return [length, 0] as XY
      const d = uv.clone().sub(material[i]).multiplyScalar(mm)
      return [edge.dot(d), edge.cross(d)] as XY
    })
    const sign = Math.sign(p.reduce((s, q) => s + q[1], 0))
    if (!sign || p.some((q) => sign * q[1] < -1e-8)) throw Error('crease crosses panel')
    return p.map(([u, v]): XY => [u, Math.max(0, v * sign)])
  })
  return { length, sides, edge: [i, j] }
}

// Intersection of a convex panel with a line parallel (axis=1) or
// perpendicular (axis=0) to the crease. Retain coincident edges.
function interval(p: XY[], axis: 0 | 1, cut: number) {
  const hits: number[] = []
  p.forEach((a, k) => {
    const b = p[(k + 1) % p.length]
    const l = a[axis] - cut,
      r = b[axis] - cut
    if (Math.abs(l) < 1e-10) hits.push(a[1 - axis])
    if (l * r < 0) hits.push(a[1 - axis] + ((b[1 - axis] - a[1 - axis]) * l) / (l - r))
  })
  return [Math.min(...hits), Math.max(...hits)]
}

// At step 17 the last four plies in the measured ray form two nested
// returns. Their material directions correspond in the ideal fold. Require
// the observed order before using this topology, even after a re-mesh.
export function creaseBands(w: Witness) {
  const [i, j] = w.worst.edge.slice().sort((a, b) => a - b)
  if (w.worst.edge.length !== 2) throw Error('missing common fold')
  const inside = panels(i, j)
  if (w.step === 9) return [inside]
  const k = w.stack.indexOf(w.worst.a)
  const left = w.stack[k - 1],
    right = w.stack[k + 2]
  const outer = left?.ids.filter((id) => right?.ids.includes(id)).sort((a, b) => a - b)
  if (inside.edge.join() !== '25,28' || outer?.join() !== '40,44') throw Error('check nesting')
  const outside = panels(outer[0], outer[1])
  if (Math.abs(outside.length - inside.length) > 1e-8) throw Error('unmatched material axes')
  return [inside, outside]
}

export function witnessStations(w: Witness, bands: Band[]) {
  const {
    edge: [i, j],
    length,
  } = bands[0]
  const axis = material[j].clone().sub(material[i]).normalize()
  return [w.worst.a, w.worst.b].map((a) => {
    const u = a.uv.dot(axis) - material[i].dot(axis) * mm
    if (u < 0 || u > length) throw RangeError('ray outside fold')
    return u
  })
}

export function roomAt(bands: Band[], u: number) {
  if (!Number.isFinite(u) || u < 0 || u > bands[0].length) throw RangeError('outside crease')
  return bands.map((b) => Math.min(...b.sides.map((p) => interval(p, 0, u)[1])))
}

// A symmetric bend consumes R*theta/2 on each side. A whole cross
// section fits iff its two outermost material points fit (convexity).
export function planBand(bands: Band[], theta: number, radius: number, thickness: number) {
  if (!(
    Number.isFinite(theta + radius + thickness) &&
    theta >= 0 &&
    theta <= Math.PI &&
    thickness > 0 &&
    radius > thickness / 2
  ))
    throw RangeError('invalid strip')
  const length = bands[0].length
  const radii = bands.map((_, k) => radius + k * thickness)
  const required = radii.map((r) => (r * theta) / 2)
  const middle = roomAt(bands, length / 2)
  let start = 0,
    end = length
  bands.forEach(({ sides }, k) => {
    for (const side of sides) {
      const [a, b] = interval(side, 1, required[k])
      start = Math.max(start, a)
      end = Math.min(end, b)
    }
  })
  if (end <= start) start = end = length / 2
  return {
    length,
    start,
    end,
    radii,
    middle,
    required,
    fraction: (end - start) / length,
    slip: theta * (radii.at(-1)! - radius),
  }
}

// Exact developable patch in a frame along the common axis. s is signed
// neutral arclength *in this ply*. The extra offset aligns the cylinders'
// centres so the two physical interfaces coincide, including on the arms.
export function ribbonPoint(
  u: number,
  s: number,
  theta: number,
  inner: number,
  radius: number,
  offset = 0,
) {
  const [x, y] = arcPoint(s, theta, radius, offset)
  return [u, x + inner - radius, y] as const
}

// Pull the two ray hits back to the flat sheet separately. They need
// not coincide along the axis after in-plane slip.
export function localFit(w: Witness, theta: number, radius: number, thickness: number) {
  const bands = creaseBands(w)
  const stations = witnessStations(w, bands)
  const plan = planBand(bands, theta, radius, thickness)
  const available = bands.map((_, k) => Math.min(...stations.map((u) => roomAt(bands, u)[k])))
  const maxRadius = Math.min(...available.map((v, k) => (2 * v) / theta - k * thickness))
  return { ...plan, stations, available, maxRadius }
}
