import { Vector3 } from 'three'
import { material, sites } from './preformMap.ts'

// Tool coordinates in the flipped frame, with the shaft at Z=0.
// The leg clamp is at (60,221). The wing pickup is on the opposite
// side of the material midpoint and follows the same 48 lip sites.
export const sideSite = [154, 216] as const
export const tipOnly = 81,
  edgeSteps = 42
export const seatDepth = 1.35
const unit = 150 / (224 * Math.SQRT2)
const [i, j] = sideSite
export const edgeRing = Array.from({ length: 48 }, (_, k) => {
  const a = (2 * Math.PI * k) / 48,
    r = sites.right[2]
  return material((i - j) * unit + r * Math.cos(a), (i + j - 224) * unit + r * Math.sin(a))
})
export function edgePoint(v: Float64Array, side: number, offset = -1) {
  const p = new Vector3()
  const sample = (id: number, w: number) => {
    const idx = 3 * (side > 0 ? id : (id % 225) * 225 + Math.floor(id / 225))
    p.x -= w * v[idx]
    p.y += w * v[idx + 1]
    p.z -= w * v[idx + 2]
  }
  if (offset < 0) sample(i + j * 225, 1)
  else for (const { weight, index } of edgeRing[offset]) sample(index, weight)
  return p
}
