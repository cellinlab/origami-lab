import { makeTrack, units, type Track } from './path.ts'

export const start = 79
export const magic = 0x314b424f // OBK1
export const header = 20

// Corrections are measured in mm on the original material mesh. Apply
// them before subdividing creases. The prefix and pivot stay untouched.
export function correct(track: Track, data: ArrayBuffer) {
  const { series, count, pivot } = track
  const base = track.frame(pivot)
  const stride = base.count * 6
  const view = new DataView(data)
  if (
    pivot >= start ||
    count <= start ||
    data.byteLength !== header + 4 * stride * (count - start) ||
    [magic, 17, base.count, count, start].some((v, i) => view.getUint32(i * 4, true) !== v)
  )
    throw Error('invalid beak correction')
  const bytes = new Uint8Array(data, header)
  const out = series.slice()
  for (let k = start; k < count; k++) {
    const row = new Float64Array(stride)
    for (let i = 0; i < stride; i++) {
      const j = (k - start) * stride * 4 + i
      const code =
        bytes[j] |
        (bytes[j + stride] << 8) |
        (bytes[j + 2 * stride] << 16) |
        (bytes[j + 3 * stride] << 24)
      row[i] = series[k][i] + ((code >>> 1) ^ -(code & 1)) / units
    }
    out[k] = row
  }
  return makeTrack(base, out, pivot)
}
