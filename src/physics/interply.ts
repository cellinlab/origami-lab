// One continuous material chart over the unfolded paper, in millimetres.
// Distinct plies at a common stack location have different (x,y) and
// can therefore feed independently. The field is shared through depth.
import type { Point } from './warp.ts'
export const interplyHash = '815f0c3f9d213ba18e371422b1fdf715e1d1c916d92c8a3fb315a12c5db11f8b'
const pitch = 0.34,
  first = 11,
  last = 183
const count = last * (last + 1) - first * (first - 1)
const side = last + 5
const size = 2 * side * side

// Expand the triangular lattice by reflection at y=x and y=0.
// Each row i has 2i scalar parameters. Both symmetry boundaries are
// free to move tangentially but have zero normal displacement.
function unpack(data: DataView, step: number) {
  const out = new Float64Array(size)
  if (!step) return out
  let base = (step - 1) * count
  for (let i = first; i <= last; i++) {
    for (let j = 0; j <= i; j++) {
      const x = data.getInt16(2 * (base + Math.max(2 * j - 1, 0)), true) / 32768
      const y = j ? data.getInt16(2 * (base + Math.min(2 * j, 2 * i - 1)), true) / 32768 : 0
      for (const sign of j === 1 ? [1, -1] : [1]) {
        const a = 2 * ((i + 1) * side + sign * j + 1),
          b = 2 * ((sign * j + 1) * side + i + 1)
        out[a] = out[b + 1] = x
        out[a + 1] = out[b] = sign * y
      }
    }
    base += 2 * i
  }
  return out
}
function weights(t: number) {
  const a = t - Math.floor(t),
    b = 1 - a
  return [
    b ** 3 / 6,
    (3 * a ** 3 - 6 * a * a + 4) / 6,
    (3 * b ** 3 - 6 * b * b + 4) / 6,
    a ** 3 / 6,
  ]
}
function displacement(net: Float64Array, x: number, y: number) {
  const u = Math.abs(x) / pitch,
    v = Math.abs(y) / pitch
  const i = Math.floor(u),
    j = Math.floor(v)
  if (i > last + 1 || j > last + 1) return [0, 0]
  const a = weights(u),
    b = weights(v)
  let dx = 0,
    dy = 0
  for (let s = 0; s < 4; s++) {
    const row = 2 * ((i + s) * side + j)
    for (let t = 0; t < 4; t++) {
      const w = a[s] * b[t]
      dx += w * net[row + 2 * t]
      dy += w * net[row + 2 * t + 1]
    }
  }
  return [dx * Math.sign(x), dy * Math.sign(y)]
}

export function interply(bytes: ArrayBuffer, delayed = true) {
  if (bytes.byteLength !== 12 * 2 * count) throw Error('interply field size')
  const data = new DataView(bytes)
  const nets = Array.from({ length: 13 }, (_, i) => unpack(data, i))
  // The derivative along either axis is a convex combination of
  // successive control differences divided by pitch. The Frobenius
  // bound is preserved by all the time blends, including transits.
  let worst = 0,
    shift = 0
  for (const net of nets) {
    for (let i = 0; i < side; i++)
      for (let j = 0; j < side; j++) {
        const k = 2 * (i * side + j)
        shift = Math.max(shift, net[k] ** 2 + net[k + 1] ** 2)
        if (i) {
          const t = k - 2 * side
          worst = Math.max(worst, (net[t] - net[k]) ** 2 + (net[t + 1] - net[k + 1]) ** 2)
        }
        if (j) worst = Math.max(worst, (net[k - 2] - net[k]) ** 2 + (net[k - 1] - net[k + 1]) ** 2)
      }
  }
  const bound = Math.sqrt(2 * worst) / pitch
  if (!(bound < 0.96)) throw Error('material shift may fold over')
  // Keep only the most recent interpolated grid. Playback builds all
  // stage objects up front, but only the active one needs a dense grid.
  let cached = -1
  const grid = new Float64Array(size)
  function frame(step: number) {
    if (!Number.isInteger(step) || step < 0 || step > 60) throw RangeError('interply frame')
    // Hold back the feed during the first part of the tuck. The clock
    // is strictly increasing (slope >= 1 - 5 pi / 34). It rejoins the
    // nominal clock with matching derivative at local knot 34.
    const clock = delayed && step < 34 ? step - 5 * Math.sin((Math.PI * step) / 34) ** 2 : step
    const k = Math.floor(clock / 5),
      t = clock / 5 - k
    function current() {
      if (!t) return nets[k]
      if (cached !== step) {
        for (let i = 0; i < size; i++) grid[i] = (1 - t) * nets[k][i] + t * nets[k + 1][i]
        cached = step
      }
      return grid
    }
    function label({ x, y, z }: Point) {
      const [dx, dy] = displacement(current(), x, y)
      return { x: x + dx, y: y + dy, z }
    }
    function trace(p: Point) {
      const g = current()
      let { x, y, z } = p
      for (let i = 0; i < 768; i++) {
        const [dx, dy] = displacement(g, x, y)
        const a = p.x - dx,
          b = p.y - dy
        if (Math.abs(a - x) + Math.abs(b - y) < 1e-12) return { x: a, y: b, z }
        x = a
        y = b
      }
      throw Error('interply inversion')
    }
    return { label, trace }
  }
  return { frame, bound, maxShift: Math.sqrt(shift) }
}
export type Slip = ReturnType<typeof interply>
