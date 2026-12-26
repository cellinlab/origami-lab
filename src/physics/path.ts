import { Vector3 } from 'three'
import { bodyMotion, station, type Sheet, type Step } from './body.ts'

// Integer residuals relative to the exact step-end specimen. One unit is
// 2^-27 mm. Each signed delta must fit int32, even for a moving wing tip.
export const units = 2 ** 27
export const version = 0x314c464f // OFL1
export const header = 20

export function unpack(data: ArrayBuffer, base: Sheet, step: Step) {
  const dv = new DataView(data)
  const n = base.count,
    stride = n * 6
  const count = dv.getUint32(12, true),
    pivot = dv.getUint32(16, true)
  if (
    dv.getUint32(0, true) !== version ||
    dv.getUint32(4, true) !== step ||
    dv.getUint32(8, true) !== n ||
    count < 2 ||
    pivot >= count ||
    count > 1024 ||
    data.byteLength !== header + 4 * stride * (count - 1)
  )
    throw Error('invalid trajectory header')
  const bytes = new Uint8Array(data, header)
  const series: Float64Array[] = new Array(count)
  const seed = new Float64Array(stride)
  for (let i = 0; i < n; i++) {
    base.x[i].toArray(seed, 3 * i)
    base.d[i].toArray(seed, 3 * (n + i))
  }
  series[pivot] = seed
  let offset = 0
  for (const direction of [-1, 1]) {
    const residual = new Float64Array(stride)
    for (let k = pivot + direction; k >= 0 && k < count; k += direction) {
      const frame = (series[k] = new Float64Array(stride))
      for (let i = 0; i < stride; i++) {
        const j = offset + i
        const code =
          bytes[j] |
          (bytes[j + stride] << 8) |
          (bytes[j + 2 * stride] << 16) |
          (bytes[j + 3 * stride] << 24)
        residual[i] += (code >>> 1) ^ -(code & 1)
        frame[i] = seed[i] + residual[i] / units
      }
      offset += 4 * stride
    }
  }
  function frame(k: number): Sheet {
    if (!Number.isInteger(k) || k < 0 || k >= count) throw RangeError('frame')
    if (k === pivot) return base
    const xyz = (offset: number) =>
      Array.from({ length: n }, (_, i) => new Vector3().fromArray(series[k], 3 * (offset + i)))
    return { ...base, x: xyz(0), d: xyz(n) }
  }
  return { count, pivot, frame, series }
}
export type Track = ReturnType<typeof unpack>
export function trajectory(track: Track) {
  const { count, pivot, frame, series } = track
  const base = frame(pivot)
  const topology = bodyMotion(base, base)
  const { n } = topology
  const travel = base.x.map((_, k) => {
    const p = new Vector3()
    const start = new Vector3().fromArray(series[0], 3 * k)
    let max = 0
    for (const row of series) max = Math.max(max, start.distanceToSquared(p.fromArray(row, 3 * k)))
    return Math.sqrt(max)
  })
  const sample = (t: number) => {
    if (!(t >= 0 && t <= 1)) throw RangeError('path fraction')
    const index = t * (count - 1),
      k = Math.min(Math.floor(index), count - 2),
      alpha = index - k
    const p: Vector3[] = new Array(n * 2)
    const point = (i: number) =>
      new Vector3()
        .fromArray(series[k], 3 * i)
        .lerp(new Vector3().fromArray(series[k + 1], 3 * i), alpha)
    for (let i = 0; i < n; i++) {
      const x = point(i),
        d = point(n + i)
      p[i] = x.clone().add(d)
      p[n + i] = x.sub(d)
    }
    return { p, u: base.u }
  }
  return { ...topology, travel, sample }
}

// Translate the section with a fixed ink mark on the returning flap.
// Keep axes parallel to the original world frame for comparable cuts.
export function stationAt(step: Step, point: Vector3, rest: Vector3): [number, number] {
  const [x, y] = station[step]
  return step === 17 ? [x + (point.x - rest.x), y + (point.y - rest.y)] : [x, y]
}

export const anchor = 46
export function follow(track: Track, step: Step, t: number) {
  const i = t * (track.count - 1),
    j = Math.min(Math.floor(i), track.count - 2)
  const get = (k: number) => new Vector3().fromArray(track.series[k], anchor * 3)
  return stationAt(step, get(j).lerp(get(j + 1), i - j), get(track.pivot))
}
