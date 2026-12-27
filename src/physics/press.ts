import { Vector3 } from 'three'
import type { Sheet } from './body.ts'
import type { Square } from './square.ts'

// Keep just the two boundary frames of the current time interval.
// Linear interpolation of x and d also interpolates both outer skins
// and the rim linearly. Normalizing d here would change the CCD path.
export function displayTrack(
  field: { count: number; at: (q: number) => { grid: (n: number) => Sheet } },
  n: number,
) {
  const cache = new Map<number, Sheet>()
  function knot(i: number) {
    let sheet = cache.get(i)
    if (!sheet) {
      sheet = field.at(i / field.count).grid(n)
      cache.set(i, sheet)
    }
    return sheet
  }
  return (q: number) => {
    if (!(q >= 0 && q <= 1)) throw RangeError('outside press timeline')
    const t = q * field.count,
      k = Math.min(Math.floor(t), field.count - 1)
    for (const i of cache.keys()) if (i !== k && i !== k + 1) cache.delete(i)
    const a = knot(k),
      b = knot(k + 1),
      f = t - k
    if (f === 0) return a
    if (f === 1) return b
    return {
      ...a,
      x: a.x.map((v, i) => v.clone().lerp(b.x[i], f)),
      d: a.d.map((v, i) => v.clone().lerp(b.d[i], f)),
    }
  }
}

type Probe = {
  begin: number
  end: number
  x: number
  radius: number
  layers: { box: number[]; sign: number; minDet: number; startZ: number[] }[]
}
// Locate actual mid-surface hits for the readout. Existence, count and
// ordering throughout each viewing window are checked separately in C++.
export function locateLayers(
  state: ReturnType<Square['at']>,
  cells: number,
  probe: Probe,
  dx = 0,
  dy = 0,
) {
  const w = 150 / cells
  if (!(Math.max(Math.abs(dx), Math.abs(dy)) <= probe.radius))
    throw RangeError('outside stack window')
  return probe.layers.map(({ box: [a, b, c, d], sign }) => {
    let u = ((a + b) * w) / 2,
      v = ((c + d) * w) / 2
    for (let i = 0; i < 12; i++) {
      const { center, du, dv } = state.frame(
        new Vector3((u - v) / Math.SQRT2, (u + v - 150) / Math.SQRT2),
      )
      const x = probe.x + dx - center.x,
        y = dy - center.y
      const det = du.x * dv.y - du.y * dv.x
      if (Math.abs(det) < 1e-6) break
      if (Math.hypot(x, y) < 1e-9) {
        if (!(u > a * w && u < b * w && v > c * w && v < d * w && sign * det > 0)) break
        return { u, v, z: center.z, sign }
      }
      u += (x * dv.y - y * dv.x) / det
      v += (y * du.x - x * du.y) / det
    }
    throw Error('unresolved layer position')
  })
}
export type { Probe }

// Cross-section for orientation only, directly from the displayed mesh.
// Use the continuous sheet for counts and material coordinates.
export function sectionPath({ x, faces }: Sheet) {
  let path = ''
  for (const [i, j, k] of faces) {
    const a = x[i],
      b = x[j],
      c = x[k]
    if (a.y < 0 === b.y < 0 && b.y < 0 === c.y < 0) continue
    let cmd = 'M'
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (p.y < 0 === q.y < 0) continue
      const t = p.y / (p.y - q.y)
      path += cmd + (p.x + t * (q.x - p.x)).toFixed(4) + ' ' + (-(p.z + t * (q.z - p.z))).toFixed(4)
      cmd = 'L'
    }
  }
  return path
}

// Opposed reverse faces in the discarded quick squeeze. Revisit the
// same material, not a nearest-point query on the corrected path.
export const pinchProbe = {
  knot: 51,
  sides: [-1, -1],
  uv: [
    [117.85260006775994, 66.39866380836001],
    [121.03087192223829, 86.26440167020642],
  ],
}
