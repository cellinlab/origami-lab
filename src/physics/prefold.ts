import { Vector3 } from 'three'
import { preFoldPose, simulate } from '../models/crane/fold.ts'
import type { Sheet } from './body.ts'

const { PI, sin, cos, abs } = Math
const Y = new Vector3(0, 1, 0)
export const gauge = 0.071,
  screen = 0.02
export const creases = [
  { start: 1, duration: 1, name: '横向对角' },
  { start: 2, duration: 1, name: '纵向对角' },
  { start: 3.25, duration: 0.75, name: '翻面折边' },
  { start: 4, duration: 0.75, name: '中线折边' },
]
export function limit(radius: number, h = gauge) {
  if (!(radius > 0 && radius < (75 * 2) / PI && h > 0 && Number.isFinite(h)))
    throw RangeError('paper parameters')
  const strain = h / (2 * radius)
  const fraction = Math.min(1, (2 * radius) / h)
  const onset = Math.acos(1 - 2 * fraction) / (2 * PI)
  return {
    gap: 2 * radius - h,
    strain,
    minRadius: h / (2 * screen),
    contact:
      radius <= h / 2 ? creases.map(({ start, duration }) => start + duration * onset) : null,
  }
}

// The coordinate s is measured on the initial sheet, across a crease.
// The two tangent tails extend exactly to the original paper edges.
export function bend(t: number, radius: number, h = gauge, index?: number) {
  const { i, axis, angle, flip } = preFoldPose(t, index)
  const bound = limit(radius, h)
  const transverse = new Vector3(-axis.y, axis.x, 0)
  const length = PI * radius,
    w = length / 2,
    k = angle / length
  function cross(s: number, z: number) {
    if (k === 0 || s <= -w) return { b: s, height: z, stretch: 1 }
    const beta = k * Math.min(length, s + w)
    const q = Math.max(0, s - w)
    return {
      b: -w + sin(beta) / k + q * cos(beta) - z * sin(beta),
      height: (2 * sin(beta / 2) ** 2) / k + q * sin(beta) + z * cos(beta),
      stretch: s > w ? 1 : 1 - z * k,
    }
  }
  function map(u: Vector3) {
    if (k === 0) return u.clone().applyAxisAngle(Y, flip)
    const { b, height } = cross(transverse.dot(u), u.z)
    const p = axis.clone().multiplyScalar(axis.dot(u)).addScaledVector(transverse, b)
    p.z = height
    return p.applyAxisAngle(Y, flip)
  }
  function normal(u: Vector3) {
    const beta = k * Math.max(0, Math.min(length, w + transverse.dot(u)))
    const d = transverse.clone().multiplyScalar(-sin(beta))
    d.z = cos(beta)
    return d.applyAxisAngle(Y, flip)
  }
  return {
    i,
    axis,
    transverse,
    angle,
    flip,
    w,
    k,
    h,
    bound,
    map,
    normal,
    cross,
    strain: (abs(k) * h) / 2,
  }
}
export type Bend = ReturnType<typeof bend>

// A change of the quadrature grid is allowed only on a flat sheet.
// In the diamond case the first and last rows consist of one vertex.
export function sheetAt(p: Bend, strips = 160): Sheet {
  if (!Number.isInteger(strips) || strips < 2 || strips % 2)
    throw RangeError('even strip count required')
  const diamond = p.i < 2,
    extent = diamond ? 150 / Math.SQRT2 : 75
  const u: Vector3[] = [],
    faces: Sheet['faces'] = []
  let a = 0,
    b = 0
  for (let j = -1; j <= strips + 1; j++) {
    const s = j < 0 ? -extent : j > strips ? extent : p.w * ((2 * j) / strips - 1)
    const side = diamond ? extent - abs(s) : extent
    const row = p.transverse.clone().multiplyScalar(s)
    const c = u.length
    u.push(row.clone().addScaledVector(p.axis, -side))
    if (side > 0) u.push(row.addScaledVector(p.axis, side))
    const d = u.length - 1
    if (j >= 0) {
      if (a !== b) faces.push([a, b, d])
      if (c !== d) faces.push([a, d, c])
    }
    a = c
    b = d
  }
  return {
    count: u.length,
    u,
    seed: u,
    faces,
    x: u.map(p.map),
    d: u.map((v) => p.normal(v).multiplyScalar(p.h / 2)),
  }
}

const flat = simulate(1)
const center = flat.findIndex((v) => v.length() < 1e-8)
const spokes = Array.from({ length: 8 }, (_, j) => {
  const direction = new Vector3(cos((j * PI) / 4), sin((j * PI) / 4), 0)
  const ray = flat
    .map((v, id) => ({
      id,
      along: v.dot(direction),
      across: abs(v.x * direction.y - v.y * direction.x),
    }))
    .filter((v) => v.across < 1e-7)
    .sort((a, b) => b.along - a.along)
  if (!ray.length || ray[0].along < 74.99 || center < 0) throw Error('missing square-base ray')
  return ray[0].id
})

// Diagnostic in the *material* plane, not a spatial intersection test.
// Two centered cylindrical strips occupy the same points on the bisector.
export function junction(t: number, radius: number) {
  if (!(t >= 5 && t <= 6)) throw RangeError('square base')
  limit(radius)
  const p = simulate(t, true)
  const rays = spokes.map((j) => p[j].clone().sub(p[center]))
  const normals = rays.map((a, j) =>
    a
      .clone()
      .cross(rays[(j + 1) % 8])
      .normalize(),
  )
  const angles = normals.map((n, j) => n.angleTo(normals[(j + 7) % 8]))
  const widths = angles.map((angle) => (radius * angle) / 2)
  const overlap = widths.map((w, j) => Math.min(w, widths[(j + 1) % 8]) / sin(PI / 8))
  return { angles, widths, overlap, max: Math.max(...overlap) }
}
