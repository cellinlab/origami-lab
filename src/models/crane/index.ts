import { Vector3, Vector2 } from 'three'
import type { Lesson } from '../../lesson.ts'
import { material, triangles, H, bill, billSlope, copies } from './pattern.ts'
import { clamp, simulate } from './fold.ts'
import { steps } from './steps.ts'
const smooth = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t))
function recommended(t: number) {
  const flip =
    smooth((t - 9) * 5) - smooth((t - 10) * 4) + smooth((t - 11) * 4) - smooth((t - 12) * 4)
  const end = smooth(t - 17),
    side = smooth(t - 12) - smooth(t - 13) - smooth(t - 15) + smooth(t - 16)
  const yaw = -0.14 + flip * Math.PI - 0.36 * end + side * 0.96
  const tilt = 0.18 + 0.337 * end + 0.3 * Math.abs(side)
  return new Vector3(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt))
}

// Keep the actual endpoints, including seam subdivisions across faces.
function pressedMarks() {
  const cap = new Set<number>(),
    tip = new Set<number>()
  for (const { vertex, point: n, face } of copies) {
    if (Math.abs(n.flat.y - H) < 1e-7) cap.add(vertex)
    if (
      face.s < 0 &&
      face.facet >= 3 &&
      Math.abs(n.local.y + 1 - bill + billSlope * n.local.x) < 1e-7
    )
      tip.add(vertex)
  }
  const lookup = (ids: Set<number>) => new Set<Vector2>([...ids].map((i) => material[i]))
  return [lookup(cap), lookup(tip)]
}
const [cap, billMark] = pressedMarks()
export const crane: Lesson = {
  name: '千纸鹤',
  steps,
  material,
  triangles,
  simulate,
  recommended,
  minFrame: (t) => 55 + 154 * (1 - smooth(t - 5)),
  crease(a, b, step) {
    // Previously pressed creases remain visible even at zero dihedral.
    if (step >= 7.5 && cap.has(a) && cap.has(b)) return 1.4
    if (step >= 14.5 && billMark.has(a) && billMark.has(b)) return 1.4
    if (
      (step >= 1.5 && Math.abs(a.y) + Math.abs(b.y) < 1e-7) ||
      (step >= 2.5 && Math.abs(a.x) + Math.abs(b.x) < 1e-7) ||
      (step >= 3.625 && Math.abs(a.x - a.y) + Math.abs(b.x - b.y) < 1e-7) ||
      (step >= 4.375 && Math.abs(a.x + a.y) + Math.abs(b.x + b.y) < 1e-7)
    )
      return 1.1
    return 0
  },
  surface(i, step, eye) {
    const { f, s, facet, turned } = triangles[i].face
    const folded = step >= (f > 0 ? 9 : 10)
    const slim = step >= (f > 0 ? 11 : 12) && turned
    const rank = folded ? [1, 2, 4, 3, 0][facet] : [4, 4, 4, 1, 0][facet]
    const front = f * eye.z >= 0
    const depth = (front ? 1 : -1) * (1 + (slim ? 10 - rank : rank) * 0.13)
    const tone =
      step < 5 ? 0 : (facet === 0 ? -0.08 : facet === 3 ? -0.07 : 0) + s * 0.024 - (slim ? 0.09 : 0)
    return [tone, depth]
  },
}
