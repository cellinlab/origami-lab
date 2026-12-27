import type { Reform } from './reform.ts'
import { assembly } from './sequence.ts'
import { drive, knots } from './feed.ts'
import { inclination, tuckPose, finish } from './tuckMesh.ts'
import { director, transport } from './spineMesh.ts'
import { project } from './tuck.ts'
import { spine } from './spine.ts'
import { h, apron, relax, type Stock, type Result } from './warpLaw.ts'
const { abs, min, max } = Math
export type Point = { x: number; y: number; z: number }
function bands(step: number) {
  const { plus, minus } = assembly(step)
  const mirrored = minus
    .slice(1)
    .reverse()
    .map(({ nx, ny, lo, w, t }) => ({ nx, ny: -ny, lo, width: w, angle: t }))
  const c = plus[0]
  return [
    ...mirrored,
    { nx: 0, ny: 1, lo: -c.w, width: c.w * 2, angle: c.t * 2 },
    ...plus.slice(1).map(({ nx, ny, lo, w, t }) => ({ nx, ny, lo, width: w, angle: t })),
  ]
}
export function history(stock: Stock, flow?: Reform) {
  let states: Result[] = []
  return Array.from({ length: finish + 1 }, (_, frame) => {
    const { part, step } = tuckPose(frame)
    const index = part === 'first' ? step : part === 'second' ? 168 : 144
    const supports = bands(index)
    // Freeze old-crease slip during superposed bending. The reduced
    // straight-section energy does not describe those extra curvatures.
    const update = part === 'first' || step === 0
    if (update) states = supports.map((b, i) => relax(b, stock, states[i]?.u ?? 0))
    return {
      flow,
      frame,
      index,
      part,
      step,
      zones: supports.map((b, i) => ({ ...states[i], ...b, loss: update ? states[i].loss : 0 })),
    }
  })
}
export type Stage = ReturnType<typeof history>[number]
export type Zone = Stage['zones'][number]
export function longitudinal(v: number) {
  const t = max(0, min(1, (abs(v) - 14) / 4, (60 - abs(v)) / 4))
  return t * t * (3 - 2 * t)
}
// x is the chart position measured from the first tangent. The source
// coordinate X=x-z*S is continuous and piecewise affine. The inverse
// moves the two skins in opposite directions without moving a cut edge.
export function shear(b: Zone, x: number, u = b.u) {
  if (x <= -apron || x >= b.width + apron) return 0
  if (x < 0) return -u * (1 + x / apron)
  if (x > b.width) return u * (1 - (x - b.width) / apron)
  return u * ((2 * x) / b.width - 1)
}
export function slide(b: Zone, X: number, z: number, u = b.u) {
  if (X <= -apron || X >= b.width + apron) return X
  const d = z * u
  if (X < d) return (X - d) / (1 + d / apron)
  if (X > b.width - d) return b.width + (X - b.width + d) / (1 + d / apron)
  return (X - d) / (1 - (2 * d) / b.width)
}
export function relabel(stage: Stage, p: Point, inverse = false) {
  const { x, y, z } = p
  if (!z) return p
  for (const b of stage.zones) {
    const X = x * b.nx + y * b.ny - b.lo
    if (X <= -apron || X >= b.width + apron) continue
    const l = x * b.ny - y * b.nx
    // For the mirrored bends l is negative. Keep only the ray pointing
    // into the original 90 degree corner.
    const u = b.u * longitudinal(l)
    if (!u) continue
    const diff = inverse ? -z * shear(b, X, u) : slide(b, X, z, u) - X
    return { x: x + diff * b.nx, y: y + diff * b.ny, z }
  }
  return p
}
export function fieldAt(stage: Stage) {
  const at = assembly(stage.index).at
  const map =
    stage.part === 'tuck'
      ? (stage.flow?.wrap(stage.step) ?? spine(inclination(stage.step)).map)
      : null
  const pre = stage.part === 'second' ? drive(stage.step / knots) : null
  return (p: Point, active = true) => {
    // Move the material column first, then shear through its thickness.
    // Suppressing shear leaves the common in-plane motion enabled.
    const moved =
      pre && stage.flow ? { ...stage.flow.slip.trace(p, stage.step / knots), z: p.z } : p
    const q = active ? relabel(stage, moved) : moved
    if (map) {
      const [x, y, z] = project(...transport(map, director(q), 2 * h))
      return { x, y, z }
    }
    const v = at(q.x, q.y, q.z)
    return pre ? pre.map(v) : { x: v.a, y: v.b, z: v.z }
  }
}
