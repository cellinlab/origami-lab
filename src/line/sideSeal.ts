import { Vector3 } from 'three'
import { datum, material, sites } from './preformMap.ts'
import { sectors } from './preformSheet.ts'
import { seatDepth } from './edgeCup.ts'

export const boot = { height: 6, shoulder: 4.1, radius: 1.5, depth: seatDepth, travel: 2.5 }
export type Hand = 'left' | 'right'

// Split every chord of the material polygon wherever it crosses a skin
// edge. Both families of diagonals are included so parity cannot omit a
// cut. An extra cut on a coplanar triangle is harmless.
function contour(hand: Hand) {
  const [x, y, r] = sites[hand],
    unit = 150 / (224 * Math.SQRT2)
  const point = (i: number) => {
    const t = (2 * Math.PI * i) / sectors
    const u = x + r * Math.cos(t),
      v = y + r * Math.sin(t)
    const a = 112 + (u + v) / (2 * unit),
      b = 112 + (v - u) / (2 * unit)
    return { u, v, lines: [a, b, a + b, a - b] }
  }
  return Array.from({ length: sectors }, (_, i) => {
    const a = point(i),
      b = point(i + 1),
      cuts = [0]
    a.lines.forEach((p, k) => {
      const q = b.lines[k]
      for (let j = Math.ceil(Math.min(p, q)); j < Math.max(p, q); j++) {
        const f = (j - p) / (q - p)
        if (f > 1e-9 && f < 1 - 1e-9) cuts.push(f)
      }
    })
    return cuts
      .sort((a, b) => a - b)
      .filter((v, j, l) => !j || v - l[j - 1] > 1e-9)
      .map((f) => {
        const u = a.u + (b.u - a.u) * f,
          v = a.v + (b.v - a.v) * f
        return { u: u - x, v: v - y, weights: material(u, v) }
      })
  }).flat()
}
export const outline = { left: contour('left'), right: contour('right') }
export function contactRing(hand: Hand, a: Float64Array, b = a, f = 0) {
  return outline[hand].map(({ weights }) => {
    const p = new Vector3(0, 0, datum)
    for (const { weight: w, index: i } of weights) {
      const at = (d: number) => w * (a[3 * i + d] + f * (b[3 * i + d] - a[3 * i + d]))
      p.x += at(0)
      p.y += at(1)
      p.z += at(2)
    }
    return p
  })
}
export function squeezeRange(ring: Vector3[], sz: number) {
  const d = ring.map((p) => p.z - sz)
  return { min: Math.min(...d), max: Math.max(...d) }
}
// The lower skirt is vertical on the contact perimeter. Its upper
// shoulder transitions to the round tube above the paper envelope.
// Move into registration before touchdown, then compress locally.
export function skirt(hand: Hand, ring: Vector3[], sx: number, sy: number, sz: number) {
  const x = hand === 'right' ? sx : -sx
  const free = Math.min(1, Math.max(0, (sz - Math.max(...ring.map((p) => p.z))) / 4))
  return ring.map((p, i) => {
    const { u, v } = outline[hand][i],
      t = Math.atan2(v, u) + ((hand === 'right' ? -1 : 1) * (1 - free) * Math.PI) / 6
    const dx = p.x + (x + u - p.x) * free,
      dy = p.y + (sy + v - p.y) * free
    return [
      new Vector3(dx, dy, Math.max(sz, p.z)),
      new Vector3(dx, dy, sz + boot.shoulder),
      new Vector3(x + boot.radius * Math.cos(t), sy + boot.radius * Math.sin(t), sz + boot.height),
    ]
  })
}
