import { crossing } from './check.ts'
import { feedAt, feedEnd, feedRig, magazine as m, weighAt, type Feed, type Pick } from './feeder.ts'
import { foldStation as f, rig } from './leaf.ts'
import { machine, type Part } from './machine.ts'
import { gatherAt, gatherRig, type GatherSpline } from './gather.ts'
import { path } from './cycle.ts'

const corner = 150 / Math.SQRT2
function paper(x: number, z: number, height: number): Part {
  return {
    id: 'paper',
    group: 'stock',
    center: [x, 0, z],
    size: [2 * corner, 2 * corner, height],
    paint: 'light',
    shape: 'box',
  }
}
// The sheet translates without rotation. Project both endpoints onto the
// same outward edge normal to separate a guide cylinder from the sheet.
function separated(a: Part, b: Part, p: Part, q: Part) {
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const gap = (sheet: Part, v: Part) =>
        (i * (v.center[0] - sheet.center[0]) + j * v.center[1]) / Math.SQRT2 -
        (v.shape === 'round' ? v.size[0] / 2 : (v.size[0] + v.size[1]) / (2 * Math.SQRT2)) -
        75
      if (Math.min(gap(a, p), gap(b, q)) >= 0) return true
    }
  return false
}
export function feedCheck(spline: GatherSpline, plies: Pick = 1, sag = 5, used: 0 | 1 = 0) {
  if (!Number.isFinite(sag) || sag < 0) throw RangeError('sag')
  const stationary = gatherRig(gatherAt(0, spline)).map((p): Part => {
    const [x, y, z] = p.size,
      c = Math.abs(Math.cos(p.roll)),
      s = Math.abs(Math.sin(p.roll))
    return { ...p, shape: 'box', size: [x, y * c + z * s, z * c + y * s] }
  })
  const layout = (n: Feed) => [...feedRig(n.fork), ...rig(n.arm), ...machine(n.head), ...stationary]
  const pliesZ = m.thickness * plies,
    height = (m.count - used - plies) * m.thickness
  const stack = paper(m.x, m.deck + height / 2, height)
  const end = plies === 1 ? feedEnd : weighAt
  let pairs = 0,
    stock = 0
  for (let t = 1; t <= end; t++) {
    const a = feedAt(t - 1, plies, used),
      b = feedAt(t, plies, used)
    const start = layout(a),
      finish = layout(b)
    // Allow a separate downward envelope during fork insertion, reading,
    // withdrawal and the horizontal flight, not at landing or lift-off.
    const drape = a.arm.z === b.arm.z && a.arm.cup && a.arm.hz >= m.forkZ ? sag : 0
    const box = (n: Feed) => paper(n.arm.x, n.arm.z - drape / 2, pliesZ + drape)
    const one = box(a),
      two = box(b)
    for (const [i, p] of start.entries()) {
      const q = finish[i]
      if (p.id !== q.id || p.size.some((v) => v <= 0)) throw Error('feed geometry')
      for (let k = 0; k < i; k++) {
        if (crossing(start[k], p, finish[k], q))
          throw Error('F-' + [t, p.id, start[k].id].join(' '))
        pairs++
      }
      for (const [u, v] of [
        [one, two],
        [stack, stack],
      ]) {
        if (crossing(u, p, v, q) && !separated(u, v, p, q))
          throw Error('F-' + [t, p.id, 'stock'].join(' '))
        stock++
      }
    }
    if (crossing(one, stack, two, stack)) throw Error('through stack')
    if (
      a.arm.x !== b.arm.x &&
      (!a.arm.cup || !b.arm.cup || a.fork || b.fork || a.arm.hz !== f.lift || b.arm.hz !== f.lift)
    )
      throw Error('unsecured crossing')
    if (
      a.arm.cup !== b.arm.cup &&
      (a.arm.x !== b.arm.x || a.arm.z !== b.arm.z || a.arm.hz !== b.arm.hz)
    )
      throw Error('moving handoff')
    if (a.arm.cup && !b.arm.cup && !a.arm.tray) throw Error('unsecured release')
    if (b.arm.cup && (b.arm.x !== b.arm.hx || Math.abs(b.arm.z + pliesZ / 2 - b.arm.hz) > 1e-9))
      throw Error('lost sheet')
  }
  // Match the A03 parked position and the original press route exactly.
  const rest = feedAt(end, plies, used)
  if (
    plies === 1 &&
    (!rest.arm.tray ||
      rest.arm.cup ||
      rest.arm.z !== f.deck ||
      rest.arm.x !== f.tray ||
      rest.arm.hx !== f.x ||
      rest.arm.hz !== f.lift ||
      rest.fork ||
      rest.head.x !== path[0].x ||
      rest.head.y !== path[0].y ||
      rest.head.jaw !== path[0].jaw)
  )
    throw Error('feed discontinuity')
  const probe = feedRig(m.reach).find((p) => p.id === 'A01-sensor1')!
  const footprint = 75 - Math.abs(probe.center[0] - m.x) / Math.SQRT2 - probe.size[0] / 2
  const guide = m.guideXY * Math.SQRT2 - m.guideR - 75
  if (Math.min(footprint, guide) <= 0) throw Error('station datum')
  return {
    plies,
    end,
    pairs,
    stock,
    sag,
    guide,
    footprint,
    forkMargin: 8 - pliesZ - sag,
    travel: f.tray - m.x,
  }
}
