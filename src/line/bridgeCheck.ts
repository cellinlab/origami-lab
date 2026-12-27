import { Vector3 as V } from 'three'
import { bridge, installedWorld, forkFlex } from './bridge.ts'
import { rotating, rig } from './turnover.ts'
import { type Part, machine } from './machine.ts'
import { crossing } from './check.ts'
import { type FormSheet } from './preformSheet.ts'
import {
  formRig,
  sequence,
  station,
  detachAt,
  heldAt,
  withdrawAt,
  landedAt,
  backInsert,
} from './preform.ts'
import { probeRig, probeDeflection } from './probe.ts'
import { formStart, formEnd, path } from './cycle.ts'
import { gatherAt, gatherRig, type GatherSpline } from './gather.ts'
import { indices } from './skins.ts'
import { receivingRims } from './receiver.ts'

export function handPair(a: Part, b: Part, p: Part, q: Part, origin = 0) {
  if (a.group !== b.group || !/^(take-)?turn-\d$/.test(a.group)) return false
  const pair = a.id + ' ' + b.id
  // Ø3 rods run inside guide slots. The welded stem and soft pad
  // intentionally intersect their own mounting hardware.
  if (/bearing(\d).*rod\1/.test(pair)) {
    for (const [bearing, rod] of [
      [a, b],
      [p, q],
    ]) {
      const side = Math.sign(bearing.center[0] - origin)
      if (
        Math.abs(rod.center[1] - bearing.center[1] - 0.5) > 0.65 ||
        Math.abs(rod.center[2] - bearing.center[2]) > 1e-9 ||
        Math.abs(rod.center[0] - bearing.center[0]) + 4 > rod.size[0] / 2 ||
        side * (rod.center[0] - origin) < 0
      )
        throw Error('B10 guide ' + pair)
    }
    return true
  }
  if (/rod(\d).*stem\1|stem(\d).*pad\2/.test(pair)) return true
  if (!/pad0.*pad1/.test(pair)) return false
  const span = (l: Part, r: Part) => new V(...l.center).sub(new V(...r.center))
  const x = span(a, b),
    y = span(p, q),
    n = x.clone().add(y).normalize()
  if (Math.min(n.dot(x), n.dot(y)) <= 2 * rig.ball) throw Error('B10 opposed fingers')
  return true
}

export function checkBridge(sheet: FormSheet, spline: GatherSpline) {
  const drive = bridge(sheet)
  const fixed = gatherRig(gatherAt(27, spline))
  const layout = (t: number) => {
    const q = sequence[t],
      local = drive.parts(t)
    const seat = q.tongue ? gatherRig(gatherAt(27 + q.tongue, spline)) : fixed
    const rest = formRig(q).concat(probeRig(q), machine(path[formStart + t]), seat)
    const world = local.map((p) => installedWorld(p, q)).concat(rest)
    return { q, local, rest, world }
  }
  const idle = layout(0)
  const externalEnd = idle.local.length + formRig(idle.q).length + probeRig(idle.q).length
  let pairs = 0,
    parked = 0,
    radius = 0,
    spins = 0
  for (let t = 1; t < path.length; t++) {
    if (t > formStart && t <= formEnd) continue
    const a = machine(path[t - 1]),
      b = machine(path[t])
    for (const p of idle.world.slice(0, idle.local.length))
      for (let j = 0; j < a.length; j++) {
        if (crossing(p, a[j], p, b[j])) throw Error('B10 parked ' + [t, p.id, a[j].id])
        parked++
      }
  }
  function envelope(p: Part, z: number): Part {
    const r = Math.hypot(
      Math.abs(p.center[0]) + p.size[0] / 2,
      Math.abs(p.center[2]) + p.size[2] / 2,
    )
    radius = Math.max(radius, r)
    return { ...p, center: [0, p.center[1], z], size: [2 * r, p.size[1], 2 * r] }
  }
  let a = idle
  const poses = [idle]
  for (let t = 1; t < sequence.length; t++) {
    const b = layout(t)
    const spin = a.q.angle !== b.q.angle
    if (spin) spins++
    if (
      b.q.axis < station.close ||
      b.q.axis > station.clear ||
      b.q.receiver < 0 ||
      b.q.receiver > station.dock
    )
      throw Error('B10 limits')
    for (const [i, p] of a.world.entries()) {
      const end = b.world[i]
      if (p.id !== end.id || p.size.some((n) => !(n > 0))) throw Error('B10 layout')
      if (spin) {
        const l = rotating(p) ? a.local[i] : p,
          r = rotating(p) ? b.local[i] : end
        if (
          a.q.axis !== b.q.axis ||
          l.center.some((x, j) => x !== r.center[j] || l.size[j] !== r.size[j])
        )
          throw Error('B10 unlocked rotation')
      }
      // All pre-handoff pairs outside the new assembly are tested by
      // the existing A04/B07/B09 sweeps. The subsequent slide and head
      // motions are checked here as well.
      if (i >= a.local.length && t <= detachAt) continue
      if (i >= externalEnd && !(t > landedAt && i < a.world.length - fixed.length)) continue
      for (let j = i + 1; j < a.world.length; j++) {
        if (i >= externalEnd && j < a.world.length - fixed.length) continue
        const r = a.world[j]
        if (spin && rotating(p) === rotating(r)) continue
        if (p.id === 'fork-pilot' && r.id === 'fork-cassette') {
          // Pilot runs inside the cassette bore. During horizontal travel
          // the entire pin must already be beyond the mouth of the bore.
          const clear = (pin: Part, front: Part) => pin.center[1] - 9 >= front.center[1] + 60
          if (!(clear(p, r) && clear(end, b.world[j])))
            for (const [pin, front] of [
              [p, r],
              [end, b.world[j]],
            ]) {
              const depth = front.center[1] + 60 - pin.center[1] + 9
              if (
                depth > 19 ||
                Math.hypot(pin.center[0] - front.center[0], pin.center[2] - front.center[2]) > 0.05
              )
                throw Error('B11 pilot clash')
            }
          continue
        }
        if (!spin && handPair(p, r, end, b.world[j])) continue
        const x = spin && rotating(p) ? envelope(a.local[i], a.q.axis) : p
        const y = spin && rotating(r) ? envelope(a.local[j], a.q.axis) : r
        if (crossing(x, y, spin ? x : end, spin ? y : b.world[j]))
          throw Error('B10 ' + [t, p.id, r.id])
        pairs++
      }
    }
    poses.push(b)
    a = b
  }
  if (
    spins !== 2 ||
    JSON.stringify(a.world) !==
      JSON.stringify(idle.world.slice(0, -fixed.length).concat(gatherRig(gatherAt(28, spline))))
  )
    throw Error('B10 not home')
  const flex = forkFlex()
  const contacts = receivingRims(sheet.skin(sequence[landedAt].k), indices().all.array).map(
    (rim, i) => {
      const gaps = rim.map((p) => rig.landZ + (i ? -21 : 2.7) - p.z)
      const low = Math.min(...gaps),
        high = Math.max(...gaps)
      if (!(low > 0 && high < (i ? 1.2 : 2.5))) throw Error('B10 seal travel')
      const margin = Math.min(low, (i ? 1.2 : 2.5) - high) - flex.total
      if (margin <= 0) throw Error('B10 receiver flex')
      return { low, high, margin }
    },
  )
  const entry = poses[backInsert]
  const cup = entry.local.find((p) => p.id === 'socket-cup')!
  const bottom = entry.q.ballZ - 3.35
  const gap = bottom - (cup.center[2] + cup.size[2] / 2)
  const extended = gap - entry.q.drop
  const budget = gap - flex.total - probeDeflection().total
  if (extended >= 0 || budget <= 0) throw Error('reverse probe clearance')
  return {
    poses,
    drive,
    summary: {
      parts: idle.local.length,
      intervals: sequence.length - 1,
      pairs,
      parked,
      radius,
      spins,
      contacts,
      flex,
      entry: { gap, extended, budget },
      first: heldAt,
      last: withdrawAt,
    },
  }
}
