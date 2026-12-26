import { Vector2, Vector3 } from 'three'

// One unit is half the diagonal of the square base. Each sector joins a
// wing corner W to a leg corner L via their common paper-edge midpoint M.
export const mm = 150 / (2 * Math.SQRT2)
export const H = Math.SQRT2 - 1
export const K = Math.tan(Math.PI / 16)
export const root = 0.555
export const pitch = 0.55
export const bill = 0.39
export const billSlope = 1.38
// Coordinates at the beak pivot. v points up the raised neck.
// The temporary opening hinge is perpendicular to the permanent crease.
export const tipDepth = (p: Vector2) => bill - 1 - p.y
export const beakSide = (p: Vector2) => tipDepth(p) - billSlope * p.x
export const reliefSide = (p: Vector2) => tipDepth(p) + p.x / billSlope
export const tilt = (s: number) => (s < 0 ? 0.37 : 0.425)
export const span = 0.405
const v = (x: number, y: number) => new Vector2(x, y)
export const O = v(0, 1),
  D = v(1 - H, H),
  C = v(0, H),
  M = v(1, 0),
  B = v(0, -1)
const W = v(0, 1 + 2 * H)
const facets = [
  [O, D, C], // cap
  [D, C, B], // wing
  [D, M, B], // wing return
  [D, M, B], // leg return
  [O, D, B], // leg
]
export type Node = { uv: Vector2; flat: Vector2; petal: Vector2; local: Vector2 }
export type Panel = { s: number; f: number; facet: number; turned: boolean; points: Node[] }
type Cut = (n: Node) => number
export const tuck: Cut = (n) => n.petal.x - K * (1 + n.petal.y)
const eps = 1e-9

function between(a: Node, b: Node, t: number): Node {
  const mix = (k: keyof Node) => a[k].clone().lerp(b[k], t)
  return { uv: mix('uv'), flat: mix('flat'), petal: mix('petal'), local: mix('local') }
}

// Clip in material coordinates. The same vertices survive every step,
// including where a later crease crosses an earlier, already folded edge.
function split(points: Node[], cut: Cut) {
  const sides: Node[][] = [[], []]
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length],
      da = cut(a),
      db = cut(b)
    if (da <= eps) sides[0].push(a)
    if (da >= -eps) sides[1].push(a)
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) {
      const p = between(a, b, da / (da - db))
      sides.forEach((side) => side.push(p))
    }
  })
  return sides.filter((p) => p.length >= 3)
}
function sector(s: number, f: number, facet: number) {
  const wing = facet <= 2
  const nodes = facets[facet].map((flat) => {
    const { x, y } = flat
    const uv = wing ? v(s * x, -f * (1 - y)) : v(s * (1 - y), -f * x)
    const petal = flat === M ? C : flat === B && wing ? W : flat
    return { uv, flat, petal, local: petal.clone() }
  })
  const [a, b, c] = nodes.map((n) => n.uv)
  if (b.clone().sub(a).cross(c.clone().sub(a)) < 0) nodes.reverse()
  const axis = v(K, 1).normalize()
  const cuts: Cut[] = [(n) => n.flat.y - H]
  if (facet === 1 || facet === 2) cuts.push((n) => n.local.y - root - pitch * n.local.x)
  if (facet >= 3) {
    cuts.push((n) => n.local.y - H + tilt(s) * n.local.x)
    if (s < 0)
      cuts.push(
        (n) => beakSide(n.local),
        (n) => reliefSide(n.local),
      )
  }
  return split(nodes, tuck).flatMap((piece) => {
    const turned = piece.some((n) => tuck(n) > eps)
    const reflected = piece.map((n) => {
      if (!turned) return n
      const r = n.petal.clone().sub(B)
      return {
        ...n,
        local: axis
          .clone()
          .multiplyScalar(2 * r.dot(axis))
          .sub(r)
          .add(B),
      }
    })
    return cuts
      .reduce<Node[][]>((ps, cut) => ps.flatMap((p) => split(p, cut)), [reflected])
      .map((points) => ({ s, f, facet, turned, points }))
  })
}

const signs = [-1, 1]
const faces = signs.flatMap((s) => signs.flatMap((f) => facets.flatMap((_, i) => sector(s, f, i))))
const key = (p: Vector2) => [p.x, p.y].map((x) => Math.round(x * 1e8)).join(',')
const index = new Map<string, number>()
export const material: Vector2[] = []
export const copies: { point: Node; face: Panel; vertex: number }[] = []
export const triangles: { ids: number[]; face: Panel }[] = []
function vertex(point: Node, face: Panel) {
  const k = key(point.uv)
  if (!index.has(k)) {
    index.set(k, material.length)
    material.push(point.uv)
  }
  const id = index.get(k)!
  copies.push({ point, face, vertex: id })
  return id
}

// Conform the subdivisions of both sides of every seam. A fan from an
// interior point retains collinear seam vertices without zero-area faces.
const corners = faces.flatMap((face) => face.points.map((n) => n.uv))
for (const face of faces) {
  const p = face.points
  const ring = p
    .flatMap((a, i) => {
      const b = p[(i + 1) % p.length],
        d = b.uv.clone().sub(a.uv)
      const ts = new Set<number>()
      for (const uv of corners) {
        const r = uv.clone().sub(a.uv),
          t = r.dot(d) / d.lengthSq()
        if (Math.abs(r.cross(d)) < eps && t > eps && t < 1 - eps) ts.add(t)
      }
      return [
        a,
        ...[...ts]
          .sort((u, v) => u - v)
          .filter((t, i, all) => !i || t - all[i - 1] > eps)
          .map((t) => between(a, b, t)),
      ]
    })
    .map((n) => vertex(n, face))
  const center = vertex(
    p.reduce((a, b, i) => between(a, b, 1 / (i + 1))),
    face,
  )
  ring.forEach((id, i) => triangles.push({ ids: [center, id, ring[(i + 1) % ring.length]], face }))
}
export type Pose = Vector3[]
