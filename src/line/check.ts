import { stylus as tool, contactZ, guides, margin, contactBounds } from './score.ts'
import { machine, type Part } from './machine.ts'
import { path, d, head, type Stop } from './cycle.ts'
// Each box plane is affine in the same monotone blend u. Intersect the
// six strict half spaces in u. Coplanar mating faces are allowed.
// Roundoff tolerance for arithmetic on coincident faces, in mm.
const eps = 1e-9
export function crossing(a: Part, b: Part, c: Part, e: Part) {
  let lo = 0,
    hi = 1
  for (let k = 0; k < 3; k++)
    for (const sign of [-1, 1]) {
      const gap = (x: Part, y: Part) =>
        sign * (x.center[k] - y.center[k]) - (x.size[k] + y.size[k]) / 2
      const x = gap(a, b) + eps,
        y = gap(c, e) + eps
      if (x >= 0 && y >= 0) return
      if (x >= 0) lo = Math.max(lo, x / (x - y))
      if (y >= 0) hi = Math.min(hi, x / (x - y))
      if (lo >= hi) return
    }
  return { lo, hi }
}
export function check(stops: Stop[] = path) {
  let pairs = 0,
    transfers = 0
  const all = stops.map((q) => {
    if (![q.tray, q.x, q.y, q.z, q.jaw].every(Number.isFinite)) throw Error('invalid pose')
    const press = q.tray === -d.pitch
    if (
      Math.abs(q.x - d.toolOffset - (press ? tool.offset : 0)) + d.blockWidth / 2 >
      (press ? tool.beam : d.beamWidth) / 2
    )
      throw Error('carriage overhang')
    if (![-d.pitch, 0, d.pitch].includes(q.tray)) throw Error('undocked stop')
    for (let j = 0; j < 3; j++) {
      const { x, y, z } = head(q, j)
      if (
        Math.abs(x - (j - 1) * d.pitch) > d.strokeX / 2 ||
        Math.abs(y) > d.strokeY / 2 ||
        z < d.deck ||
        z > d.deck + d.strokeZ ||
        q.jaw > (press ? tool.jaw : d.jawHome) ||
        q.jaw < d.jawHome - d.jawStroke ||
        Math.abs(q.tray) > d.travel / 2
      )
        throw Error('travel limit')
    }
    const parts = machine(q)
    if (parts.some((a) => a.size.some((v) => !(v > 0)))) throw Error('invalid size')
    return parts
  })
  for (let j = 1; j < all.length; j++) {
    checkPress(stops[j - 1], stops[j])
    const a = all[j - 1],
      b = all[j]
    if (stops[j - 1].tray !== stops[j].tray) {
      transfers++
      for (const q of [stops[j - 1], stops[j]])
        if (q.x || q.y || q.z !== d.park || q.jaw !== d.jawHome) throw Error('transfer interlock')
    }
    for (let i = 0; i < a.length; i++) {
      if (a[i].id !== b[i].id) throw Error('part change')
      for (let k = 0; k < i; k++) {
        pairs++
        if (crossing(a[i], a[k], b[i], b[k])) throw Error([j, a[i].id, a[k].id].join(' '))
      }
    }
  }
  return { parts: all[0].length, pairs, transfers, intervals: stops.length - 1 }
}

// Between stops XYZ is affine in u. The eroded diamond is convex.
// Contact moves only on prescribed guide segments. All indexing is in air.
export function checkPress(a: Stop, b: Stop) {
  if (a.tray !== -d.pitch || b.tray !== a.tray) return
  const z = Math.min(a.z, b.z)
  if (z >= tool.hover) return
  if (a.jaw !== tool.jaw || b.jaw !== tool.jaw || z < contactZ - 1e-10)
    throw Error('press interlock')
  const plan = b.score
  if (!plan || plan.phase === 'travel' || plan.phase === 'done' || !guides[plan.index])
    throw Error('unplanned descent')
  const levels = {
    touch: [tool.hover, tool.gauge],
    load: [tool.gauge, contactZ],
    draw: [contactZ, contactZ],
    release: [contactZ, tool.gauge],
    lift: [tool.gauge, tool.hover],
  }
  const [from, to] = levels[plan.phase]
  if (a.z !== from || b.z !== to) throw Error('wrong pressure phase')
  const { start, end } = guides[plan.index]
  const point = plan.phase === 'release' || plan.phase === 'lift' ? end : start
  for (const [q, p] of [
    [a, point],
    [b, plan.phase === 'draw' ? end : point],
  ] as const) {
    if (Math.hypot(q.x - p.x, q.y - p.y) > 1e-7 || margin(p) < tool.border - 1e-9)
      throw Error('off guide')
  }
  if (z <= tool.gauge) contactBounds(tool.gauge - z)
}
