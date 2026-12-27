// Inverse material map on two strips of the central panel, upstream
// of the first old return. u is the carrier coordinate, y the label.
// The same map acts through the full thickness. It is the identity at
// all four edges and has strictly positive derivative in u.
import { core, offset, radius, hinge } from './tuck.ts'
import { witness } from './tuckProbe.ts'

export const strips = [
  { lo: 2, hi: 9, width: 2.25, gain: -0.5 },
  { lo: -34, hi: -2, width: 4.4, gain: 0.18 },
] as const
export function flow(i: number) {
  const fixed = witness(i)
  const amount = fixed.compression / (((1 + offset) * Math.PI * radius) / (2 * core))
  function ramp(v: number) {
    const t = Math.max(0, Math.min(1, v))
    return t * t * (3 - 2 * t)
  }
  function label(u: number, l: number) {
    const { lo, hi, width, gain } = strips[Number(l < 0)]
    if (l <= lo || l >= hi || Math.abs(u) >= width) return u
    const activation = ramp((l - lo) / 3) * ramp((hi - l) / 3)
    return u * (1 + gain * amount * activation * (1 - (u / width) ** 2) ** 3)
  }
  function carrier(y: number, l: number) {
    if (label(y, l) === y) return y
    let a = 0,
      b: number = strips[Number(l < 0)].width
    for (let j = 0; j < 44; j++) {
      const u = (a + b) * 0.5
      if (label(u, l) > Math.abs(y)) b = u
      else a = u
    }
    return Math.sign(y) * (a + b) * 0.5
  }
  const local = {
    compression: 1 - (1 - fixed.compression) / (1 + strips[0].gain * amount),
    stretch: (1 + fixed.stretch) / (1 + strips[1].gain * amount) - 1,
  }
  return { label, carrier, fixed, local }
}

// At h=pi/2 on the root window, projection perpendicular to the
// axis is a single curve in x,z parameterized by lateral(). Every
// continuous mid-surface path between these endpoints visits each
// intermediate parameter, even with axial slip. Its length is at least
// the sum of the projected chords in parameter order.
export function rootBound(divisions = 32) {
  if (!Number.isSafeInteger(divisions) || divisions < 1) throw RangeError('invalid division count')
  const end = hinge(Math.PI / 2),
    width = strips[1].width
  let prev = end(0, -6, 0),
    length = 0
  for (let i = 1; i <= divisions; i++) {
    const p = end((width * i) / divisions, -6, 0)
    length += Math.hypot(p[0] - prev[0], p[2] - prev[2])
    prev = p
  }
  return { width, length, strain: length / width - 1 }
}
