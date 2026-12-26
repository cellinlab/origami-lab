import type { Vector3 } from 'three'
import type { Track } from '../../src/physics/path.ts'
import { start } from '../../src/physics/beak.ts'
import { vectors, heading } from '../path/witness.ts'

// With linear motion each planar angle has a constant cross product
// over a quadratic squared length. After clearing both denominators
// the sign of the difference is the sign of a quadratic.
export function progress(track: Track, goal: Vector3) {
  const read = (k: number) => {
    const { faces, u, x } = track.frame(k)
    return {
      v: vectors(faces, u, x),
      offset: x[30].clone().sub(goal),
      angle: heading(faces, u, x).relative,
    }
  }
  let a = read(start - 1)
  const curve = [[a.angle, a.offset.length()]]
  let worst = start,
    back = 0,
    retreat = 0,
    turnMin = Infinity,
    approachMin = Infinity
  for (let k = start; k < track.count; k++) {
    const b = read(k)
    curve.push([b.angle, b.offset.length()])
    if (a.angle - b.angle > back) {
      worst = k
      back = a.angle - b.angle
    }
    retreat = Math.max(retreat, b.offset.length() - a.offset.length())
    const cross = a.v.map((p, i) => p.y * b.v[i].x - p.x * b.v[i].y)
    const numerator = (t: number) => {
      const [tip, neck] = a.v.map((v, i) => {
        const p = v.clone().lerp(b.v[i], t)
        if (p.x >= 0) throw Error('angular branch')
        return p.x * p.x + p.y * p.y
      })
      return cross[1] * tip - cross[0] * neck
    }
    const l = numerator(0),
      r = numerator(1),
      m = numerator(0.5)
    const q = 2 * (l + r - 2 * m)
    const t = q > 0 ? (q + l - r) / (2 * q) : 0
    turnMin = Math.min(turnMin, l, r, t > 0 && t < 1 ? numerator(t) : Infinity)
    // Squared distance is convex so its largest derivative is at the end.
    approachMin = Math.min(approachMin, b.offset.dot(a.offset.clone().sub(b.offset)))
    a = b
  }
  return { start, back, worst, retreat, turnMin, approachMin, curve }
}
