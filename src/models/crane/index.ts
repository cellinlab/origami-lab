import { Vector3, Vector2 } from 'three'
import type { Lesson } from '../../lesson.ts'
import { material, triangles, H, beakSide, copies } from './pattern.ts'
import { clamp, simulate } from './fold.ts'
import { layerOffset } from './layers.ts'
import { steps } from './steps.ts'
const smooth = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t))
function recommended(t: number) {
  const flip =
    smooth((t - 9) * 5) - smooth((t - 10) * 4) + smooth((t - 11) * 4) - smooth((t - 12) * 4)
  const end = smooth(t - 17),
    side = smooth(t - 12) - smooth(t - 13) - smooth(t - 14) + smooth(t - 15)
  // Look across the opening pocket, then return to the reference view.
  const petal =
    smooth((t - 8.25) * 3) - smooth((t - 8.7) / 0.3) + smooth((t - 9.4) * 4) - smooth((t - 9.8) * 5)
  const beak = smooth((t - 16.35) * 4) - smooth((t - 16.8) * 5)
  const yaw = -0.14 + flip * Math.PI - 0.36 * end + side * 0.96 - 0.57 * petal - 0.54 * beak
  const tilt = 0.18 + 0.337 * end + 0.3 * Math.abs(side) - 0.68 * beak
  return new Vector3(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt))
}

// Keep the actual endpoints, including seam subdivisions across faces.
function pressedMarks() {
  const cap = new Set<number>(),
    tip = new Set<number>()
  for (const { vertex, point: n, face } of copies) {
    if (Math.abs(n.flat.y - H) < 1e-7) cap.add(vertex)
    if (face.s < 0 && face.facet >= 3 && Math.abs(beakSide(n.local)) < 1e-7) tip.add(vertex)
  }
  const lookup = (ids: Set<number>) => new Set<Vector2>([...ids].map((i) => material[i]))
  return [lookup(cap), lookup(tip)]
}
const [cap, billMark] = pressedMarks()
const pivot = copies.find(
  ({ face, point }) =>
    face.s < 0 &&
    face.facet >= 3 &&
    Math.abs(point.local.x) + Math.abs(beakSide(point.local)) < 1e-7,
)!.vertex
export const crane: Lesson = {
  name: '千纸鹤',
  steps,
  material,
  triangles,
  simulate,
  recommended,
  minFrame: (t) => 55 + 154 * (1 - smooth(t - 5)),
  detail(t) {
    if (t <= 16 || t >= 17) return
    return { vertex: pivot, width: 44, weight: smooth((t - 16) * 5) - smooth((t - 16.8) * 5) }
  },
  crease(a, b, step) {
    // Previously pressed creases remain visible even at zero dihedral.
    if (step >= 7.5 && cap.has(a) && cap.has(b)) return 1.4
    if (step >= 16.2 && billMark.has(a) && billMark.has(b)) return 1.4
    if (
      (step >= 1.5 && Math.abs(a.y) + Math.abs(b.y) < 1e-7) ||
      (step >= 2.5 && Math.abs(a.x) + Math.abs(b.x) < 1e-7) ||
      (step >= 3.625 && Math.abs(a.x - a.y) + Math.abs(b.x - b.y) < 1e-7) ||
      (step >= 4.375 && Math.abs(a.x + a.y) + Math.abs(b.x + b.y) < 1e-7)
    )
      return 1.1
    return 0
  },
  surface(i, step, eye, normal) {
    const { f, s, facet, turned } = triangles[i].face
    const slim = step >= (f > 0 ? 11 : 12) && turned
    const depth = layerOffset(i, step) * Math.sign(normal.dot(eye))
    const tone =
      step < 5 ? 0 : (facet === 0 ? -0.08 : facet === 3 ? -0.07 : 0) + s * 0.024 - (slim ? 0.09 : 0)
    return [tone, depth]
  },
}
