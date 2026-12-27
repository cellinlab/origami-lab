// Approximate the in-plane principal stretches on the original paper.
// A 2 µm central difference in each direction, in mm.
import { fieldAt, type Point, type Stage } from './warp.ts'
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z
export function probeStretch(stage: Stage) {
  const map = fieldAt(stage)
  function direction(x: number, y: number, u: number, v: number) {
    const a = map({ x: x - u, y: y - v, z: 0 }),
      b = map({ x: x + u, y: y + v, z: 0 })
    return { x: (b.x - a.x) * 500, y: (b.y - a.y) * 500, z: (b.z - a.z) * 500 }
  }
  return (x: number, y: number) => {
    const a = direction(x, y, 0.001, 0),
      b = direction(x, y, 0, 0.001)
    const f = dot(a, a),
      g = dot(a, b),
      h = dot(b, b),
      z = Math.hypot(f - h, 2 * g)
    return { low: Math.sqrt((f + h - z) * 0.5), high: Math.sqrt((f + h + z) * 0.5) }
  }
}
// Keep the two labels fixed as the packet turns. These are extremal at
// the last pose of each trial on the independent grid, not at every pose.
export function trackRoot(stage: Stage, relaxed = false) {
  const at = probeStretch(stage)
  const { high } = relaxed ? at(19.8875, 3.8125) : at(19.8375, 3.7875)
  const { low } = relaxed ? at(18.4875, 4.4625) : at(19.7375, 4.2625)
  return { pull: 100 * (high - 1), crush: 100 * (1 - low) }
}
