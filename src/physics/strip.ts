import type { Motion } from './body.ts'
import type { Vector3 } from 'three'

// Uniform cylindrical bend with tangent straight portions. s is the
// signed distance across the neutral surface in the untouched sheet.
// The axial coordinate along the crease is unchanged.
export function strip(angle: number, strain = 0.02, h = 0.071) {
  if (!(angle > 0 && angle < 180 && strain > 0 && strain < 1 && h > 0))
    throw RangeError('invalid strip')
  const theta = (angle * Math.PI) / 180,
    radius = h / (2 * strain),
    width = radius * theta
  function map(s: number, z: number, t: number) {
    if (!(Math.abs(z) <= h / 2 && t >= 0 && t <= 1)) throw RangeError('outside strip')
    const v = Math.min(width / 2, Math.max(-width / 2, s))
    const k = t / radius
    const a = k * v
    const sn = Math.sin(a),
      cs = Math.cos(a)
    return {
      x: (k === 0 ? v : sn / k) - z * sn + (s - v) * cs,
      y: (k === 0 ? 0 : (2 * Math.sin(a / 2) ** 2) / k) + z * cs + (s - v) * sn,
      stretch: Math.abs(s) > width / 2 ? 1 : 1 - z * k,
    }
  }
  return { width, radius, h, map }
}

// Intersect the material normal line through the edge midpoint with
// the opposite sides of the two adjacent reference triangles.
export function available(faces: Motion['faces'], u: Vector3[], [i, j]: number[]) {
  const a = u[i],
    b = u[j],
    e = b.clone().sub(a)
  const sides = faces
    .filter((f) => f.includes(i) && f.includes(j))
    .map((f) => {
      const p = u[f.find((k) => k !== i && k !== j)!].clone().sub(a)
      const proj = p.dot(e) / e.lengthSq()
      const height = Math.abs(e.x * p.y - e.y * p.x) / e.length()
      return height / (1 + 2 * Math.abs(proj - 0.5))
    })
  if (sides.length !== 2 || !sides.every((v) => v > 0)) throw Error('not an interior hinge')
  return sides
}
