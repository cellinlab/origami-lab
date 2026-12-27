import data from './braceLoad.json' with { type: 'json' }
import source from './alternate.json' with { type: 'json' }
import { pinch } from './brace.ts'

if (
  data.parent !== source.hash ||
  data.rows.length !== 2 * source.spans ||
  data.site !== 203 ||
  data.preload !== pinch.preload ||
  Math.abs(data.overhang - (pinch.y - pinch.stop + 66)) > 1e-8 ||
  data.rows.some(
    (row) =>
      row.length !== 10 ||
      !row.every((v) => Number.isFinite(v) && v >= 0) ||
      Math.min(row[4], row[5]) <= 0 ||
      Math.abs(row[9] - row[6] / (2 * Math.min(row[4], row[5]))) > 1e-7,
  )
)
  throw Error('B09-H reaction table')

export const requiredGrip = Math.max(...data.rows.map((row) => row[9]))
export function gripLoad(advance: number) {
  if (!(advance >= 0 && advance <= data.rows.length)) throw RangeError('B09-H load')
  const first = Math.max(0, Math.ceil(advance) - 1)
  const [free, held, seamFree, seamHeld, bottom, top, shear, right, left, mu] = data.rows[first]
  return { free, held, seamFree, seamHeld, bottom, top, shear, right, left, mu }
}
