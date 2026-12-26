import type { Step } from './body.ts'
import { makeTrack, units, type Track } from './path.ts'
export const tag = 0x3141464f
export function adjust(source: Track, step: Step, patch: ArrayBuffer) {
  const { count, pivot, series } = source
  const origin = source.frame(pivot)
  const n = origin.count
  const view = new DataView(patch)
  let p = 0
  const read = () => {
    const a = view.getInt32(p, true)
    p += 4
    return a
  }
  if ([tag, step, n, count, pivot].some((i) => read() !== i)) throw Error('invalid fold correction')
  const m = read()
  if (m <= 0 || m > n || patch.byteLength !== 4 * (6 + m + 6 * count * m))
    throw Error('invalid fold block')
  const active = Array.from({ length: m }, read)
  if (active.some((v, j) => v < 0 || v >= n || (j > 0 && v <= active[j - 1])))
    throw Error('invalid fold node')
  const rows = series.map((values) => {
    const out = values.slice()
    for (const i of active)
      for (const off of [0, n]) for (let k = 0; k < 3; k++) out[3 * (off + i) + k] += read() / units
    return out
  })
  // The old reference pose is itself adjusted. Keep frame(pivot) in sync
  // with the same row that trajectory() interpolates in the browser.
  const x = origin.x.map((v, i) => v.clone().fromArray(rows[pivot], i * 3))
  const d = origin.d.map((v, i) => v.clone().fromArray(rows[pivot], (n + i) * 3))
  return makeTrack({ ...origin, x, d }, rows, pivot)
}
