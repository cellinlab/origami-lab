import type { Track } from './path.ts'
import { gauge, screen } from './prefold.ts'

// Return the extrema of the distance between the two endpoints of each
// original through-sheet segment. No triangle normals or tets enter this
// computation. The motion is piecewise affine in these tracks.
export function throughRanges(rows: Track['series'], n: number) {
  if (!Number.isInteger(n) || n < 1 || rows.length < 2 || rows.some((row) => row.length !== 6 * n))
    throw Error('paired points')
  const ranges = Array.from({ length: n }, (_, i) => ({
    i,
    min: Infinity,
    max: 0,
    lowTime: 0,
    highTime: 0,
  }))
  for (let k = 1; k < rows.length; k++) {
    const a = rows[k - 1],
      b = rows[k]
    for (const r of ranges) {
      const j = 3 * (n + r.i),
        x = a[j],
        y = a[j + 1],
        z = a[j + 2]
      const u = b[j],
        v = b[j + 1],
        w = b[j + 2]
      const dx = u - x,
        dy = v - y,
        dz = w - z
      const dd = dx * dx + dy * dy + dz * dz
      const f = dd === 0 ? 0 : Math.min(1, Math.max(0, -(x * dx + y * dy + z * dz) / dd))
      const lo = (x + f * dx) ** 2 + (y + f * dy) ** 2 + (z + f * dz) ** 2
      const start = x * x + y * y + z * z,
        end = u * u + v * v + w * w
      if (!Number.isFinite(lo + start + end)) throw Error('invalid segment')
      if (lo < r.min) {
        r.min = lo
        r.lowTime = k - 1 + f
      }
      if (start > r.max) {
        r.max = start
        r.highTime = k - 1
      }
      if (end > r.max) {
        r.max = end
        r.highTime = k
      }
    }
  }
  for (const r of ranges) {
    r.min = 2 * Math.sqrt(r.min)
    r.max = 2 * Math.sqrt(r.max)
  }
  return ranges
}
export function fibers(rows: Track['series'], n: number) {
  const ranges = throughRanges(rows, n)
  const always = ranges.filter((r) => r.min > gauge * (1 + screen) + 1e-9).length
  const fixed = ranges.reduce((a, b) => (a.min >= b.min ? a : b))
  const peak = ranges.reduce((a, b) => (a.max >= b.max ? a : b))
  return { fixed, peak, always, n }
}
