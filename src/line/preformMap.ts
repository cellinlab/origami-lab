import { fixture, contact } from './handoff.ts'
import { Vector3 } from 'three'
import { type Kami, kamiGauge } from '../physics/kami.ts'
import { travel } from './gather.ts'
import d from './dimensions.json' with { type: 'json' }

// All coordinates refer to the same 150 mm sheet. On the upper face of the
// original flat diamond, +Y becomes the underside after the A04 roll.
const n = 224,
  unit = 150 / (n * Math.SQRT2),
  corner = (n - 36) * unit
export const sites = {
  right: [50, -52, 1.6],
  left: [-50, -52, 1.6],
  back: [50, 52, 1.6],
  crown: [0, -20, 4],
  prop: [0, 20, 2.3],
  lower: [0, corner, 4],
  tip: [0, -corner, 4],
} as const
export type Site = keyof typeof sites
export const datum = d.deck + travel.datum
// Same alternating diagonal as skins.ts. The barycentric weights do not
// change with time. Linear interpolation commutes with this evaluation.
export function material(u: number, v: number) {
  const a = (n + (u + v) / unit) / 2,
    b = (n + (v - u) / unit) / 2
  if (a < 0 || b < 0 || a > n || b > n) throw Error('contact beyond sheet')
  const i = Math.min(n - 1, Math.floor(a)),
    j = Math.min(n - 1, Math.floor(b))
  const x = a - i,
    y = b - j,
    w = (i + j) % 2 ? Math.max(0, x + y - 1) : Math.min(x, y)
  return [1 - x - y + w, x - w, y - w, w].map((weight, k) => {
    const p = i + (k % 2),
      q = j + Math.floor(k / 2)
    return {
      weight,
      index: p + q * (n + 1),
      mark: new Vector3((p - q) * unit, (p + q - n) * unit, kamiGauge / 2),
    }
  })
}
export function toolSite(sheet: Kami, k: number) {
  const pose = sheet.at(k / sheet.count)
  return (site: Site, angle?: number) => {
    const [x, y, r] = sites[site],
      u = angle === undefined ? x : x + r * Math.cos(angle),
      v = angle === undefined ? y : y + r * Math.sin(angle)
    const result = new Vector3(0, 0, datum)
    for (const { mark, weight } of material(u, v)) result.addScaledVector(pose.map(mark), weight)
    return result
  }
}
export function driveData(s: Kami) {
  if (s.tick(33) !== 34 || s.tick(73) !== 74 || s.open !== 148) throw Error('preform timeline')
  return Array.from({ length: 90 }, (_, i) => {
    const k = i < 75 ? i : 148 + i - 75
    const at = toolSite(s, k),
      side = at('right'),
      top = at(k < 148 ? 'crown' : 'tip'),
      low = at('prop')
    if (k >= fixture.first) {
      const p = contact(s, k),
        h = fixture.cup - fixture.compression
      top.y = p.upper.y + h * p.ny
      top.z = d.deck + p.upper.z + h * p.nz - fixture.cup
    }
    return [side.x, side.y, side.z, top.y, top.z, low.z]
  })
}
