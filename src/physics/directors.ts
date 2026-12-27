import { makeTrack, units, type Track } from './path.ts'
import type { Step } from './body.ts'

// ODR1 is a delta stream for the two surfaces of the already refined
// solid. Changing a director moves its two ends by opposite amounts.
export function directors<T extends Track>(input: T, step: Step, bytes: ArrayBuffer) {
  const { count, pivot } = input
  const base = input.frame(pivot),
    n = base.count
  const view = new DataView(bytes)
  if (
    bytes.byteLength !== 16 + 12 * n * count ||
    [0x3152444f, step, n, count].some((v, k) => view.getUint32(4 * k, true) !== v)
  )
    throw Error('invalid director correction')
  const residual = new Float64Array(3 * n)
  let offset = 16
  const series = input.series.map((row) => {
    const next = row.slice()
    for (let k = 0; k < 3 * n; k++, offset += 4) {
      residual[k] += view.getInt32(offset, true)
      if (Math.abs(residual[k]) > units * 0.15) throw Error('director displacement out of bounds')
      next[3 * n + k] += residual[k] / units
    }
    return next
  })
  const d = base.d.map((v, i) => v.clone().fromArray(series[pivot], (n + i) * 3))
  return { ...input, ...makeTrack({ ...base, d }, series, pivot) }
}
