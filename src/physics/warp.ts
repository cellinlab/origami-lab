import type { Slip } from './interply.ts'
import { motion, type Seat } from './seat.ts'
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
function bands(step: number, pitch?: number) {
  const { plus, minus } = assembly(step, pitch)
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
export function history(stock: Stock, flow?: Reform, seat?: Seat, slip?: Slip) {
  let states: Result[] = []
  return Array.from({ length: finish + 1 }, (_, frame) => {
    const { part, step } = tuckPose(frame)
    const index = part === 'first' ? step : part === 'second' ? 168 : 144
    // Even on the reverse arc, prescribe the reference circular
    // fold's shear history. This is not a new force equilibrium.
    const supports = bands(index, flow?.pitch)
    // Freeze old-crease slip during superposed bending. The reduced
    // straight-section energy does not describe those extra curvatures.
    const update = part === 'first' || step === 0
    if (update) states = supports.map((b, i) => relax(b, stock, states[i]?.u ?? 0))
    return {
      flow,
      seat: motion(frame, seat ?? (flow?.pitch ? 'full' : undefined), flow?.pitch),
      interply: part === 'tuck' && step ? slip?.frame(step) : undefined,
      frame,
      index,
      part,
      step,
      zones: supports.map((b, i) => ({ ...states[i], ...b, loss: update ? states[i].loss : 0 })),
    }
  })
}
export type Stage = ReturnType<typeof history>[number] & {
  laminate?: (p: Point, inverse: boolean) => Point
}
export type Zone = Stage['zones'][number]
export function longitudinal(v: number) {
  const t = max(0, min(1, (abs(v) - 14) / 4, (60 - abs(v)) / 4))
  return t * t * (3 - 2 * t)
}
// x is the chart position measured from the first tangent. The source
// coordinate X=x-z*S is continuous and piecewise affine. The inverse
// moves the two skins in opposite directions without moving a cut edge.
export function shear(b: Zone, x: number, u = b.u, apronWidth = apron) {
  if (x <= -apronWidth || x >= b.width + apronWidth) return 0
  if (x < 0) return -u * (1 + x / apronWidth)
  if (x > b.width) return u * (1 - (x - b.width) / apronWidth)
  return u * ((2 * x) / b.width - 1)
}
export function slide(b: Zone, X: number, z: number, u = b.u, apronWidth = apron) {
  if (X <= -apronWidth || X >= b.width + apronWidth) return X
  const d = z * u
  if (X < d) return (X - d) / (1 + d / apronWidth)
  if (X > b.width - d) return b.width + (X - b.width + d) / (1 + d / apronWidth)
  return (X - d) / (1 - (2 * d) / b.width)
}
// On the six old returns, taper the slip support into the narrowing
// corner. The transverse shift leaves the axial coordinate l unchanged.
function ramp(t: number) {
  const f = max(0, min(1, t))
  return f * f * (3 - 2 * f)
}
export function sectionSlip(stage: Stage, b: Zone, l: number) {
  const s = abs(l)
  const base = b.u * longitudinal(l)
  // The wide packet has different tangent lines. Use a fixed shear
  // fraction only where the seven full 1 mm aprons remain disjoint.
  if (stage.flow?.pitch) return [base * 0.22, apron] as const
  if (!stage.flow?.adaptive || stage.part !== 'tuck' || !stage.step || b.nx === 0)
    return [base, apron] as const
  const width = max(0.05, min(apron, 0.085 * (s - 2.35)))
  const target = b.u * 0.54 * ramp((s - 3) / 1.5) * ramp((62.95 - s) / 1.5)
  return [base + (target - base) * ramp(stage.step / 13), width] as const
}
export function relabel(stage: Stage, p: Point, inverse = false) {
  if (stage.laminate) return stage.laminate(p, inverse)
  const { x, y, z } = p
  if (!z) return p
  for (const b of stage.zones) {
    const X = x * b.nx + y * b.ny - b.lo
    if (X <= -apron || X >= b.width + apron) continue
    const l = x * b.ny - y * b.nx
    // For the mirrored bends l is negative. Keep only the ray pointing
    // into the original 90 degree corner.
    const [u, width] = sectionSlip(stage, b, l)
    if (!u || X <= -width || X >= b.width + width) continue
    const diff = inverse ? -z * shear(b, X, u, width) : slide(b, X, z, u, width) - X
    return { x: x + diff * b.nx, y: y + diff * b.ny, z }
  }
  return p
}
// Invert the three transports in the opposite order to fieldAt.
export function sourceAt(stage: Stage, p: Point, active: boolean) {
  const q = active ? relabel(stage, p, true) : p
  const mark =
    stage.flow && stage.part === 'second'
      ? { ...stage.flow.slip.materialAt(q, stage.step / knots), z: p.z }
      : q
  return stage.interply?.label(mark) ?? stage.seat?.shift?.label(mark) ?? mark
}
export function fieldAt(stage: Stage) {
  const at = assembly(stage.index, stage.flow?.pitch).at
  const map =
    stage.part === 'tuck'
      ? (stage.flow?.wrap(stage.step) ?? spine(inclination(stage.step)).map)
      : null
  const pre = stage.part === 'second' ? drive(stage.step / knots) : null
  return (p: Point, active = true) => {
    // Move the material column first, then shear through its thickness.
    // Suppressing shear leaves the common in-plane motion enabled.
    const mark = stage.interply?.trace(p) ?? stage.seat?.shift?.trace(p) ?? p
    const moved =
      pre && stage.flow ? { ...stage.flow.slip.trace(mark, stage.step / knots), z: p.z } : mark
    const q = active ? relabel(stage, moved) : moved
    if (stage.seat) return stage.seat.at(q)
    if (map) {
      const [x, y, z] = project(...transport(map, director(q, undefined, at), 2 * h))
      return { x, y, z }
    }
    const v = at(q.x, q.y, q.z)
    return pre ? pre.map(v) : { x: v.a, y: v.b, z: v.z }
  }
}
