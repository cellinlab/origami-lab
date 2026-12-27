import { d } from './cycle.ts'
import { station, landedAt, sequence, type Form } from './preform.ts'
import { fingerParts } from './turnover.ts'
import { type bridge } from './bridge.ts'
import type { Part, XYZ } from './machine.ts'

// C12 uses the four material sites from the final B10 grip, with a fixed
// half-turn relative to the paper chart. It has no rotating axle. The
// longitudinal beams stop at a crossbar on the operator side of the deck.
export function takeRig(drive: ReturnType<typeof bridge>, q: Form): Part[] {
  const hands = drive.pose({
    ...sequence[landedAt],
    outside: q.takeOut,
    spread: q.takeGap,
    rearOut: 0,
    rearOpen: 0,
  })
  const y = q.takeY,
    z = station.land + q.takeZ
  const parts: Part[] = fingerParts(hands, 37).map((p) => ({
    ...p,
    group: 'take-' + p.group,
    id: 'take-' + p.id,
    center: [d.pitch - p.center[0], p.center[1] + y, z - p.center[2]],
  }))
  function add(id: string, center: XYZ, size: XYZ, paint: string) {
    center[0] += d.pitch
    parts.push({ group: 'take', id: 'take-' + id, center, size, paint, shape: 'box' })
  }
  add('apron', [0, -287, 8], [300, 224, 16], 'slate')
  for (const s of [-1, 1]) {
    add('stay' + s, [s * 74, y - 19, z], [8, 146, 8], 'slate')
    for (const py of [-159, -362])
      add('leg' + s + 'at' + py, [s * 132, py, 47], [14, 14, 62], 'teal')
    add('way' + s, [s * 132, -224, 84], [14, 310, 12], 'steel')
    add('truck' + s, [s * 132, y - 96, 97], [22, 38, 14], 'teal')
    add('lift' + s, [s * 136, y - 96, 144], [12, 24, 80], 'ivory')
    add('block' + s, [s * 124, y - 96, z], [12, 20, 20], 'orange')
  }
  add('cross', [0, y - 96, z], [236, 8, 12], 'teal')
  return parts
}
export function carried(q: Form): XYZ {
  return [d.pitch, q.takeY, station.land + q.takeZ]
}
