import { boot, contactRing, squeezeRange, outline } from '../src/line/sideSeal.ts'
import { type FormSheet } from '../src/line/preformSheet.ts'
import { datum } from '../src/line/preformMap.ts'
import { sequence } from '../src/line/preform.ts'
import { indices } from '../src/line/skins.ts'
import data from '../src/line/preform.json' with { type: 'json' }

// Check the top transition against swept triangle boxes relative to the
// tube. From there down to each material chord the skirt is vertical,
// so diskAudit covers that zone. Z differences at every cut are affine
// in the common interpolation parameter. The reverse retraces them.
export function auditSideSeal(sheet: FormSheet, gpu = false) {
  const faces = indices().all.array
  const skin = (k: number) => (gpu ? Float64Array.from(sheet.skin(k), Math.fround) : sheet.skin(k))
  let gap = Infinity,
    radius = 0
  const rows = []
  let a = skin(0)
  for (let k = 0; k <= sheet.peak; k++) {
    const b = k ? skin(k) : a,
      q = sequence[k + 6],
      r = sequence[k ? k + 5 : 6]
    const values = []
    for (const hand of ['left', 'right'] as const) {
      const sign = hand === 'left' ? -1 : 1
      const ring = contactRing(hand, b)
      for (const p of ring) radius = Math.max(radius, Math.hypot(p.x - sign * q.sx, p.y - q.sy))
      const { min, max } = squeezeRange(ring, q.sz)
      if (!(min > 0 && max < boot.travel)) throw Error('side skirt outside travel ' + k)
      values.push(min, max)
      const pad = boot.radius + 1e-4,
        x0 = r.sx * sign,
        x1 = q.sx * sign
      for (let j = 0; j < faces.length; j += 3) {
        const u = 3 * faces[j],
          v = 3 * faces[j + 1],
          w = 3 * faces[j + 2]
        if (
          Math.min(a[u] - x0, a[v] - x0, a[w] - x0, b[u] - x1, b[v] - x1, b[w] - x1) > pad ||
          Math.max(a[u] - x0, a[v] - x0, a[w] - x0, b[u] - x1, b[v] - x1, b[w] - x1) < -pad
        )
          continue
        if (
          Math.min(
            a[u + 1] - r.sy,
            a[v + 1] - r.sy,
            a[w + 1] - r.sy,
            b[u + 1] - q.sy,
            b[v + 1] - q.sy,
            b[w + 1] - q.sy,
          ) > pad ||
          Math.max(
            a[u + 1] - r.sy,
            a[v + 1] - r.sy,
            a[w + 1] - r.sy,
            b[u + 1] - q.sy,
            b[v + 1] - q.sy,
            b[w + 1] - q.sy,
          ) < -pad
        )
          continue
        const z =
          Math.max(
            a[u + 2] - r.sz,
            a[v + 2] - r.sz,
            a[w + 2] - r.sz,
            b[u + 2] - q.sz,
            b[v + 2] - q.sz,
            b[w + 2] - q.sz,
          ) + datum
        gap = Math.min(gap, boot.shoulder - z)
      }
    }
    rows.push({ k, sz: q.sz, values })
    a = b
  }
  if (!(gap > 0 && radius < boot.radius)) throw Error('skirt shoulder ' + gap + ' ' + radius)
  const min = Math.min(...rows.flatMap((p) => [p.values[0], p.values[2]]))
  const max = Math.max(...rows.flatMap((p) => [p.values[1], p.values[3]]))
  return {
    rows,
    summary: {
      hash: data.hash,
      min,
      max,
      low: rows.find((p) => p.values.includes(min))!.k,
      high: rows.find((p) => p.values.includes(max))!.k,
      depth: boot.depth,
      gap,
      radius,
      cuts: outline.right.length,
    },
  }
}
