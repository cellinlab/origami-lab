import { Vector3 as V } from 'three'
import { sectors } from './handoff.ts'
import { rig } from './turnover.ts'

// Vertical rays from below after a half turn hit the highest local skin first.
// Use the same triangles as the WebGL display including the closing sidewalls.
export function receivingRims(x: Float64Array, tri: ArrayLike<number>) {
  return [
    [rig.frontY, 4],
    [rig.rearY, 2],
  ].map(([cy, r]) => {
    const faces: number[] = []
    for (let j = 0; j < tri.length; j += 3) {
      const a = 3 * tri[j],
        b = 3 * tri[j + 1],
        c = 3 * tri[j + 2]
      if (
        Math.min(x[a + 1], x[b + 1], x[c + 1]) > cy + r ||
        Math.max(x[a + 1], x[b + 1], x[c + 1]) < cy - r ||
        Math.min(x[a], x[b], x[c]) > r ||
        Math.max(x[a], x[b], x[c]) < -r
      )
        continue
      faces.push(j)
    }
    return Array.from({ length: sectors }, (_, k) => {
      const u = (2 * Math.PI * k) / sectors,
        px = -r * Math.cos(u),
        py = cy - r * Math.sin(u)
      let highest = -Infinity
      for (const j of faces) {
        const a = 3 * tri[j],
          b = 3 * tri[j + 1],
          c = 3 * tri[j + 2]
        const dx = x[b] - x[a],
          dy = x[b + 1] - x[a + 1],
          ex = x[c] - x[a],
          ey = x[c + 1] - x[a + 1]
        const den = dx * ey - dy * ex
        if (Math.abs(den) < 1e-12) continue
        const i = ((px - x[a]) * ey - (py - x[a + 1]) * ex) / den,
          h = ((py - x[a + 1]) * dx - (px - x[a]) * dy) / den
        if (i >= -1e-9 && h >= -1e-9 && i + h <= 1 + 1e-9)
          highest = Math.max(highest, x[a + 2] * (1 - i - h) + x[b + 2] * i + x[c + 2] * h)
      }
      if (!Number.isFinite(highest)) throw Error('receiver overhang')
      return new V(-px, py, rig.landZ - highest)
    })
  })
}
