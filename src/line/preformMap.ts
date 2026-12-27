import { travel } from './gather.ts'
import d from './dimensions.json' with { type: 'json' }

// All coordinates refer to the same 150 mm sheet. On the upper face of the
// original flat diamond, +Y becomes the underside after the A04 roll.
const n = 224,
  unit = 150 / (n * Math.SQRT2),
  corner = (n - 36) * unit
export const sites = {
  right: [46.5, -51.25, 1.35],
  left: [-46.5, -51.25, 1.35],
  back: [46.5, 51.25, 1.35],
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
    return { weight, index: p + q * (n + 1) }
  })
}
