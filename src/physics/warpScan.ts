// Material gradients in and near the seven old bends. This is a sampled
// failure search, separate from the continuous collision tests on the skin.
import { fieldAt, type Stage, relabel, type Point } from './warp.ts'
import { knots } from './feed.ts'
import { h } from './warpLaw.ts'
import { strain } from './warpProbe.ts'
type Worst = { frame: number; band: number; s: number; offset: number; z: number; p: Point }
export function scanBends(stages: Stage[], from: number, to: number, active = true) {
  let count = 0
  let lo = 1,
    hi = 1,
    det = 1,
    low = 1,
    high = 1
  let min: Worst | undefined, max: Worst | undefined, volume: Worst | undefined
  for (let frame = from; frame <= to; frame++) {
    const stage = stages[frame],
      map = fieldAt(stage)
    for (const [band, b] of stage.zones.entries()) {
      const d = [
        -0.4,
        ...[0.001, 0.15, 0.33, 0.5, 0.67, 0.85, 0.999].map((t) => t * b.width),
        b.width + 0.4,
      ]
      for (let s = 3.1; s < 62.9; s += 0.5)
        for (const offset of d) {
          const l = band < 3 ? -s : s
          const D = b.lo + offset
          const x = l * b.ny + D * b.nx,
            y = -l * b.nx + D * b.ny
          if (Math.hypot(x, y) > 62.95 || x < Math.abs(y)) continue
          for (const z of [-h, -h / 2, 0, h / 2, h]) {
            const q = active ? relabel(stage, { x, y, z }, true) : { x, y, z },
              p =
                stage.flow && stage.part === 'second'
                  ? { ...stage.flow.slip.materialAt(q, stage.step / knots), z }
                  : q,
              r = strain(map, p, active)
            if (!Number.isFinite(r.low + r.high + r.lo + r.hi + r.det) || r.det <= 0)
              throw Error(JSON.stringify({ frame, band, s, offset, z, p, r }))
            if (r.det < det) volume = { frame, band, s, offset, z, p }
            if (r.low < low) min = { frame, band, s, offset, z, p }
            if (r.high > high) max = { frame, band, s, offset, z, p }
            low = Math.min(low, r.low)
            high = Math.max(high, r.high)
            det = Math.min(det, r.det)
            lo = Math.min(lo, r.lo)
            hi = Math.max(hi, r.hi)
            count++
          }
        }
    }
  }
  for (const w of [min, max, volume]) {
    if (!w) continue
    const map = fieldAt(stages[w.frame])
    const a = strain(map, w.p, active),
      b = strain(map, w.p, active, 5e-7)
    if (
      Math.max(Math.abs(a.high - b.high), Math.abs(a.low - b.low), Math.abs(a.det - b.det)) > 1e-5
    )
      throw Error('unresolved extremum ' + JSON.stringify(w))
  }

  return { count, lo, hi, low, high, det, min, max, volume }
}
export function locate(stages: Stage[], frame: number, active: boolean) {
  const result = scanBends(stages, frame, frame, active)
  const peak = result.high - 1 >= 1 - result.low ? result.max : result.min
  const deviation = Math.max(1 - result.low, result.high - 1)
  const marker =
    peak && deviation > 1e-6 ? strain(fieldAt(stages[frame]), peak.p, active).mid : undefined
  return { ...result, peak, deviation, marker }
}
