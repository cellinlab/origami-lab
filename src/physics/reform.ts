import { spine } from './spine.ts'
import { inclination } from './tuckMesh.ts'
import { field } from './feed.ts'
import type { WrapMap } from './spineMesh.ts'

export const digest = '922716c4ef840a59874a3792030495130647b5e002931b3a87e0623ccb7ff1e5'
const dim = 16,
  pitch = 0.6,
  width = 2 * dim + 1,
  size = (dim + 1) * width
function weights(a: number) {
  const b = 1 - a
  return [
    b ** 3 / 6,
    (3 * a ** 3 - 6 * a * a + 4) / 6,
    (3 * b ** 3 - 6 * b * b + 4) / 6,
    a ** 3 / 6,
  ]
}
// A lateral, odd shift and a longitudinal, even shift, in the opened
// packet's coordinates. The taper pins the old outer returns. Keep v,
// including the signed skin depth, in millimetres throughout.
export function planes(bytes: ArrayBuffer) {
  const raw = new DataView(bytes)
  if (raw.byteLength !== 13 * 2 * size * 4) throw Error('reform data size')
  const values = Float64Array.from(
    { length: 13 * 2 * size },
    (_, i) => raw.getInt32(4 * i, true) / 2 ** 22,
  )
  if (values.subarray(0, 2 * size).some((x) => x !== 0)) throw Error('nonzero handoff')
  return function plane(step: number) {
    if (!Number.isInteger(step) || step < 0 || step > 60) throw RangeError('tuck time')
    const knot = Math.min(11, Math.floor(step / 5)),
      fraction = step / 5 - knot
    const c = Float64Array.from({ length: 2 * size }, (_, i) => {
      const j = 2 * size * knot + i
      return values[j] * (1 - fraction) + values[j + 2 * size] * fraction
    })
    return function move(u: number, l: number) {
      if (!step || Math.abs(l) >= (dim + 2) * pitch) return
      const edge =
        (20.682873349706515 - l) * Math.tan(Math.PI / 16) +
        0.2027008607913683 / Math.cos(Math.PI / 16)
      const t = Math.min(1, (edge - Math.abs(u) - 0.11) / 1.85)
      if (t <= 0) return
      const I = Math.floor(u / pitch),
        J = Math.floor(l / pitch)
      const a = weights(u / pitch - I),
        b = weights(l / pitch - J)
      let x = 0,
        y = 0
      for (let r = 0; r < 4; r++)
        for (let s = 0; s < 4; s++) {
          const i = I + r - 1,
            j = J + s - 1
          if (Math.abs(i) > dim || Math.abs(j) > dim) continue
          const k = Math.abs(i) * width + j + dim
          x += Math.sign(i) * c[k] * a[r] * b[s]
          y += c[k + size] * a[r] * b[s]
        }
      const h = t * t * (3 - 2 * t)
      return [u + x * h, l + y * h] as const
    }
  }
}
export function reform(feed: ArrayBuffer, bytes: ArrayBuffer) {
  const slip = field(feed),
    plane = planes(bytes)
  const wrap: WrapMap = (step) => {
    const map = spine(inclination(step), undefined, true).map
    const move = plane(step)
    return (u, l, v) => {
      const q = move(u, l)
      return q ? map(q[0], q[1], v) : map(u, l, v)
    }
  }
  return { slip, wrap, plane }
}
export type Reform = ReturnType<typeof reform> & { adaptive?: boolean; pitch?: 0.12 }
