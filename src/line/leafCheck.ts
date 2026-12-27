import { crossing } from './check.ts'
import { machine, type Part } from './machine.ts'
import { leafStart, leafEnd, path } from './cycle.ts'
import {
  rig,
  program,
  leafAt,
  targets,
  foldStation as f,
  grips,
  type Block,
  type LeafPose,
} from './leaf.ts'

const { abs, PI, cos, sin } = Math,
  tol = 1e-8
const radius = 150 / Math.SQRT2
export function checkHold(q: LeafPose) {
  const at = (a: number, b: number) => abs(a - b) < tol
  if (!q.tray && !q.cup && !q.leaves) throw Error('unsupported')
  if (q.tray && (!at(q.x, f.tray) || !at(q.z, f.deck) || q.angle || q.yaw)) throw Error('tray lock')
  if (q.cup && (!at(q.hx, q.x) || !at(q.hz, q.z + f.gauge / 2) || q.angle))
    throw Error('lost centre')
  if (
    q.leaves &&
    (!at(q.x, f.x) ||
      !at(q.z, f.z) ||
      !at(q.yaw, targets[q.fold]) ||
      q.gap ||
      q.away !== f.reach ||
      q.turn !== (q.fold < 2 ? 0 : PI))
  )
    throw Error('leaf lock')
  if (q.angle && (!q.leaves || q.cup || !at(q.hz, f.lift) || !at(q.hx, q.fold < 2 ? f.tray : f.x)))
    throw Error('bend interlock')
  if (q.turn !== 0 && q.turn !== PI && q.away !== f.outer) throw Error('turn interlock')
}
export function verifyHandoff(a: LeafPose, b: LeafPose) {
  if (a.x !== b.x && [a, b].some((q) => q.away !== f.outer || q.hz !== f.lift || !q.cup))
    throw Error('crossing interlock')
  for (const key of ['tray', 'cup', 'leaves'] as const) {
    if (
      a[key] !== b[key] &&
      ['x', 'z', 'hx', 'hz', 'turn', 'away', 'angle', 'yaw', 'gap'].some(
        (k) => a[k as keyof LeafPose] !== b[k as keyof LeafPose],
      )
    )
      throw Error('switch under motion')
  }
  if (!['tray', 'cup', 'leaves'].some((k) => a[k as keyof LeafPose] && b[k as keyof LeafPose]))
    throw Error('no handoff')
  if (a.turn !== b.turn && (a.away !== f.outer || b.away !== f.outer)) throw Error('turn interlock')
  if (a.yaw !== b.yaw && (!a.cup || !b.cup || a.gap < f.clearance || b.gap < f.clearance))
    throw Error('index interlock')
}
// For each spinning segment q is evaluated at the middle. A bent endpoint
// is an integral of unit tangents. Its d/dθ norm is bounded by the material
// length from the fixed tangent, plus the offset of the roll axis.
function envelope(p: Block, roll: number, turn: number) {
  const side = p.group.endsWith('1') ? (p.group.endsWith('-1') ? -1 : 1) : 0
  if (!side) return p
  const rotor = p.group.startsWith('leaf')
  const [x, y, z] = p.size,
    c = abs(cos(p.roll)),
    s = abs(sin(p.roll))
  const theta = side > 0 ? roll : 0
  const shift = theta * (f.reach + (PI * f.radius) / 2 + f.pinDepth + f.gauge / 2)
  const lift =
    p.id.endsWith('tower') || p.id.endsWith('foot')
      ? 0
      : shift + turn * (f.pinDepth + f.gauge / 2 + f.clearance)
  const arm = rotor ? (theta + turn) * Math.hypot(34, 6) : 0
  if (p.id.endsWith('rail')) return p
  return {
    ...p,
    size: [x, c * y + s * z + 2 * (shift + arm), s * y + c * z + 2 * (lift + arm)],
  } as Part
}
function paperBox(q: LeafPose, bend: boolean) {
  const sign = q.turn === 0 ? 1 : -1
  // |y| <= extent + 2w + t/2, |z-z0| <= extent+w+t/2.
  return {
    center: [q.x, 0, q.z + (bend ? sign * 56 : 0)],
    size: [2 * radius, 2 * (bend ? 114 : radius), f.gauge + (bend ? 112 : 0)],
  } as Part
}
function spinBox(p: Block) {
  const [x, y, z] = p.size,
    c = abs(cos(p.roll)),
    s = abs(sin(p.roll))
  return { ...p, size: [x, c * y + s * z, s * y + c * z] } as Part
}
// A single supporting plane must separate both ends of the linear
// translation. The diamond rotates only in the clear at the folding bay.
function outside(a: LeafPose, b: LeafPose, p: Part, q: Part) {
  if (a.yaw || b.yaw || a.angle || b.angle) return false
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const gap = (s: LeafPose, r: Part) =>
        sx * (r.center[0] - s.x) + sy * r.center[1] - (r.size[0] + r.size[1]) / 2
      if (Math.min(gap(a, p), gap(b, q)) >= radius) return true
    }
  return false
}
// Vertical drape allowance over the entire straight, horizontal crossing.
// It is a swept volume, not a prediction of the deflected shape.
export function transferClearance(away: number, sag: number) {
  const k = program.findIndex((q, i) => i > 0 && q.x !== program[i - 1].x)
  const [a, b] = [program[k - 1], program[k]]
  const apron = (q: LeafPose) => {
    const box = paperBox(q, false)
    box.center[2] -= sag / 2
    box.size[2] += sag
    return box
  }
  const begin = apron(a),
    end = apron(b)
  const obstacles = rig({ ...a, away })
    .filter((p) => p.group !== 'shuttle')
    .map(spinBox)
    .concat(machine(path[leafStart]))
  return obstacles
    .filter((p) => crossing(begin, p, end, p) && !outside(a, b, p, p))
    .map((p) => p.id)
}
export function validateLeaf(beamHeight = 40) {
  const parked = rig(program[0], beamHeight),
    line = machine(path[leafStart])
  let pairs = 0,
    paper = 0,
    boxes = 0,
    depth = 0
  const overlap = (a: Part, b: Part, c: Part, d: Part) => {
    pairs++
    return crossing(a, b, c, d)
  }
  // The extension stays at home during every other segment of the line.
  let previous = machine(path[0])
  for (let i = 1; i < path.length; i++) {
    const next = machine(path[i])
    if (i <= leafStart || i > leafEnd)
      for (let j = 0; j < previous.length; j++)
        for (const p of parked)
          if (overlap(p, previous[j], p, next[j]))
            throw Error('park ' + i + ' ' + p.id + ' ' + next[j].id)
    previous = next
  }
  // All parts on each rigid plate are disjoint in its own frame.
  for (const [i, p] of parked.entries())
    for (const q of parked.slice(i + 1))
      if (p.group === q.group && p.group.startsWith('leaf') && overlap(p, q, p, q))
        throw Error('leaf assembly')
  const at = (q: LeafPose) => rig(q, beamHeight)
  function bound(left: number, right: number, level = 0) {
    const a = leafAt(left),
      b = leafAt(right),
      m = leafAt((left + right) / 2)
    const roll = abs(a.angle - b.angle) / 2,
      turn = abs(a.turn - b.turn) / 2
    const bending = !!(a.angle || b.angle)
    const rotating = !!(roll || turn)
    const start = rotating ? at(m).map((p) => envelope(p, roll, turn)) : at(a).map(spinBox)
    const end = rotating ? start : at(b).map(spinBox)
    const n = start.length
    const first = paperBox(a, bending),
      last = paperBox(b, bending)
    boxes++
    depth = Math.max(level, depth)
    const split = (one: string, two: string) => {
      if (!rotating || level >= 15) throw Error('A03 ' + left + ' ' + one + ' ' + two)
      const mid = (left + right) / 2
      bound(left, mid, level + 1)
      bound(mid, right, level + 1)
    }
    for (const [j, p] of start.concat(line).entries()) {
      const q = j < n ? end[j] : p
      for (let i = 0; i < Math.min(j, n); i++) {
        if (start[i].group === p.group && p.group.startsWith('leaf')) continue
        if (overlap(start[i], p, end[i], q)) return split(start[i].id, p.id)
      }
      // Outer tangent half spaces separate both leaves from the bent
      // finite sheet. Shafts lie on the same outer side of those planes.
      if (bending && p.group.startsWith('leaf')) continue
      paper++
      if (crossing(first, p, last, q) && !outside(a, b, p, q)) return split('paper', p.id)
    }
  }
  for (const [k, q] of program.entries()) {
    checkHold(q)
    if (!k) continue
    verifyHandoff(program[k - 1], q)
    checkHold(leafAt(k - 0.5))
    bound(k - 1, k)
  }
  const w = (PI * f.radius) / 2
  const margin =
    (radius - f.reach - Math.max(...grips.map(([x, y]) => abs(x) + abs(y)))) / Math.SQRT2 - 4
  if (
    margin < 0 ||
    f.reach - 34 < w ||
    f.outer - Math.hypot(34, 6) < radius ||
    f.radius <= f.gauge / 2
  )
    throw Error('contact footprint')
  return {
    parts: parked.length,
    segments: program.length - 1,
    boxes,
    pairs,
    paper,
    depth,
    margin,
    corner: radius,
    previousClearance: f.lift - f.gauge - 186,
    sag20: transferClearance(f.outer, 20),
    gap: 2 * f.radius - f.gauge,
    strain: f.gauge / (2 * f.radius),
  }
}
