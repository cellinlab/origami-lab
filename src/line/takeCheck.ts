import { rig, program } from './leaf.ts'
import { gatherAt, gatherRig, type GatherSpline } from './gather.ts'
import { path, d, formStart, formEnd } from './cycle.ts'
import { machine, type Part } from './machine.ts'
import { crossing } from './check.ts'
import { type checkBridge, handPair } from './bridgeCheck.ts'
import { takeRig, carried } from './take.ts'
import { takeStart, takeEnd, station, unloadAt, sequence } from './preform.ts'
import type { FormSheet } from './preformSheet.ts'
type Trial = ReturnType<typeof checkBridge>
export function takeCheck(
  { drive, poses, summary }: Trial,
  sheet: FormSheet,
  spline: GatherSpline,
) {
  const parked = takeRig(drive, sequence[0]),
    full = takeRig(drive, sequence[takeEnd])
  let pairs = 0
  const tools = (t: number) =>
    t <= takeStart ? parked : t >= takeEnd ? full : takeRig(drive, sequence[t])
  // The A station and rising receiver cannot enter the C corridor.
  // Hinges rotate about X. The two A03 parts with yaw are round, so
  // their X extent is invariant as well.
  const left = Math.min(...parked.map((p) => p.center[0] - p.size[0] / 2))
  const right = Math.max(
    ...program.flatMap((p) => rig(p).map((b) => b.center[0] + b.size[0] / 2)),
    ...Array.from({ length: 29 }, (_, t) =>
      gatherRig(gatherAt(t, spline)).map((p) => p.center[0] + p.size[0] / 2),
    ).flat(),
  )
  if (summary.radius >= left) throw Error('C12 rotating frame')
  if (right >= left) throw Error('C12 lateral envelope ' + [left, right])
  const end = poses[0].world.length - gatherRig(gatherAt(27, spline)).length
  const split = end - machine(path[0]).length
  const get = (i: number) => {
    const t = i - formStart
    const other =
      i >= formStart && i <= formEnd
        ? poses[t].world.slice(0, end)
        : poses[0].world.slice(0, split).concat(machine(path[i]))
    return { take: tools(t), other }
  }
  const skin = sheet.skin(sheet.last)
  let lo = Infinity,
    hi = -Infinity,
    rear = -Infinity,
    front = Infinity,
    span = 0
  for (let k = 0; k < skin.length; k += 3) {
    const z = station.land - skin[k + 2]
    lo = Math.min(lo, z)
    hi = Math.max(hi, z)
    span = Math.max(span, Math.abs(skin[k]))
    rear = Math.max(rear, skin[k + 1])
    front = Math.min(front, skin[k + 1])
  }
  // Along B -> C only X changes for the sheet. Even the trailing
  // edge must stay behind the entire parked C12 frame in Y.
  if (parked.some((p) => p.center[1] + p.size[1] / 2 >= front)) throw Error('C12 blocked approach')
  const [x, y, z] = carried(sequence[takeEnd])
  const lip = poses[unloadAt].world.find((p) => p.id === 'socket-cup')!
  const gap = lo + z - station.land - (lip.center[2] + lip.size[2] / 2)
  const exitY = rear + y
  // Once parked, the paper keeps the last grip pose. This fixed box must
  // clear all returning mechanisms, including the remaining empty cycle.
  const sample: Part = {
    id: 'sheet',
    group: 'test',
    center: [x, (rear + front) / 2 + y, (lo + hi) / 2 + z - station.land],
    size: [2 * span, rear - front, hi - lo],
    shape: 'box',
    paint: 'ivory',
  }
  if (!(gap > 0 && exitY < -175)) throw Error('C12 insufficient rise ' + gap)
  let a = get(0)
  for (let i = 1; i < path.length; i++) {
    const b = get(i)
    for (const [j, p] of a.take.entries()) {
      const r = b.take[j]
      if (p.id !== r.id || p.size.some((v) => !(v > 0))) throw Error('C12 identity')
      if (i === 1 || a.take !== b.take)
        for (let k = 0; k < j; k++) {
          if (handPair(a.take[k], p, b.take[k], r, d.pitch)) continue
          if (crossing(p, a.take[k], r, b.take[k]))
            throw Error('C12 self ' + [i, p.id, a.take[k].id])
          pairs++
        }
      for (const [k, v] of a.other.entries()) {
        if (v.id !== b.other[k].id) throw Error('C12 part change')
        if (crossing(p, v, r, b.other[k])) throw Error('C12 hardware ' + [i, p.id, v.id])
        pairs++
      }
    }
    if (i > formStart + takeEnd)
      for (const [k, v] of a.other.entries()) {
        if (v.id === b.other[k].id && crossing(sample, v, sample, b.other[k]))
          throw Error('C12 retained sheet ' + [i, v.id])
      }
    a = b
  }
  const points = tools(unloadAt).filter((p) => p.shape === 'ball')
  if (points.length !== 8) throw Error('C12 pad count')
  return { parts: parked.length, pairs, left, right, lo, hi, span, rear, front, gap, exitY }
}
