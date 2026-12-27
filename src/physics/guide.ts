import { crossSection, dimensions, over, shoulder } from './rollProfile.ts'
import { extra, reach, radius, rollStart, flat, pleat, last, rim, root } from './pleat.ts'
const { sin, cos, abs, min, max, PI } = Math
export const inclined = [
  { angle: (18.6 * PI) / 180, a: 0.88 },
  { angle: (18.8 * PI) / 180, a: 2.78 },
]
export const firstStop = 24,
  front = 76,
  back = 128,
  aligned = 240,
  compact = 320,
  finish = last + compact
const Rc = 1.83,
  M = 1.36 - (PI * Rc) / 2
// Reshape the bend in two phases. Change the axes on a fully closed
// cross section, then feed material to remove its straight connector.
export function guide(i: number) {
  if (!(i >= 0 && i <= finish)) throw RangeError('corner frame')
  const fraction = (l: number, h: number) => min(1, max(0, (i - l) / (h - l)))
  const enter = fraction(0, firstStop),
    f = fraction(back, aligned),
    g = fraction(aligned, compact)
  const mid = M * (1 - f),
    r = Rc + (radius - Rc) * f,
    w = (PI * r) / 2
  const delta = over + (extra - over) * g,
    easing = shoulder + (0.4 - shoulder) * g
  const { land } = dimensions(delta, easing)
  const sides = inclined.map(({ angle, a }, side) => {
    const s = sin(angle * (1 - f)),
      c = cos(angle * (1 - f))
    const start = a + (rollStart - a) * f
    const b = w + (side ? -mid : mid)
    const sec = crossSection(
      side ? fraction(front, back) : fraction(firstStop, front),
      delta,
      easing,
    )
    return { s, c, start, b, sec }
  })
  const later = i >= compact ? pleat(i - compact) : null
  function at(x: number, y: number, z = 0) {
    if (later) return { x, ...later.at(y, z) }
    if (!enter) return { x, v: y, u: z }
    const sign = y >= mid ? 1 : -1,
      k = enter / r
    const h = abs(y - mid)
    if (h <= w) {
      const a = k * h
      return { x, v: mid + sign * (1 / k - z) * sin(a), u: (2 * sin(a / 2) ** 2) / k + z * cos(a) }
    }
    const { s, c, start, b, sec } = sides[sign === 1 ? 0 : 1]
    const q = abs(y) * c - x * s - start
    const p = sec(q, z)
    const a = k * w
    const tail = abs(y) - b + (p.v - q) * c
    return {
      x: x - (p.v - q) * s,
      v: mid + sign * ((1 / k - p.d) * sin(a) + cos(a) * tail),
      u: (2 * sin(a / 2) ** 2) / k + p.d * cos(a) + sin(a) * tail,
    }
  }
  // Grid lines move along the material as the ruling rotates. Preserve
  // the two polygon endpoints and the kink in the far edge on both sides.
  function material(X: number, Y: number) {
    if (later) return { x: X, y: Y }
    const y = abs(Y),
      sign = Y < 0 ? -1 : 1
    const { s, c, start, b } = sides[sign === 1 ? 0 : 1]
    const left = y === X
    const corner = 2 * rim - root
    let v: number
    if (y <= reach) v = (y / reach) * b
    else if (y <= rollStart) {
      const low = left ? start / (c - s) : (start + s * root) / c
      v = b + ((low - b) * (y - reach)) / (rollStart - reach)
    } else if (y <= corner) {
      const low = left ? start / (c - s) : (start + s * root) / c
      const high = left ? (start + land) / (c - s) : (start + land + s * root) / c
      const edge = left ? (corner * c - root * s) / (c - s) : corner
      v =
        y <= flat
          ? low + ((high - low) * (y - rollStart)) / (flat - rollStart)
          : high + ((edge - high) * (y - flat)) / (corner - flat)
    } else {
      const edge = left ? (corner * c - root * s) / (c - s) : corner
      v = edge + ((rim - edge) * (y - corner)) / (rim - corner)
    }
    return { x: left ? v : min(root, 2 * rim - v), y: sign * v }
  }
  return { at, material, sides, mid, r, w, delta, easing, land }
}
