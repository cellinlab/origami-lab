// C14. Two fixed nests. The C12 bridge makes the extra Y travel while
// holding the sheet. Reuse the calibrated vertical handoff at each site.
import { d, frame, gatherEnd, type Stop } from './cycle.ts'
import { feedEnd, feedFrame, withFeeder, type Pick } from './feeder.ts'
import {
  delivered,
  output,
  outputAt,
  outputFrame,
  outputRig,
  slide,
  startOutput,
  withOutput,
} from './output.ts'
import { setLipTravel, type Course } from './controller.ts'
import { boot } from './sideSeal.ts'
import type { Part, XYZ } from './machine.ts'
import { cradle, station } from './preform.ts'

export const seats = [-684, -480] as const
export type Lane = 0 | 1
export const startDrop = startOutput + feedEnd
// After the receiver is retracted in B, return directly to A. The old
// no-load neck, beak and wing excursions belong to the dry-run route.
export const stride = gatherEnd + feedEnd + delivered + 1
export const legs = [-159, -362, -566, -784]
export const batchDuration = [3400, 2500] as const
const stages = (n: Lane) => {
  const target = n ? '近位' : '远位'
  return [
    ['待检位保持', ''],
    [target + '空托锁紧，确认两轴同步', target + '占用或未锁'],
    ['夹架送往' + target, '双轨到位偏差'],
    ...output.slice(3, 9).map(([signal, fault]) => [signal, fault]),
    ['空夹架高位返回', '夹架未退清'],
    ['确认' + target + '试片已离夹', '试片未离夹'],
    ['空夹架回到取件初位', '夹架未复位'],
  ]
}
const events = [stages(0), stages(1)]
export function deposit(n: Lane, t: number) {
  const o = outputAt(t)
  const u = (o.y - slide.outY) / (slide.inY - slide.outY)
  const y = -cradle.stroke + (seats[n] + cradle.stroke) * u
  const paper: XYZ = [d.pitch, t < 5 ? y : seats[n], o.paper[2]]
  return { ...o, y, paper, take: { ...o.take, takeY: y }, action: events[n][Math.ceil(t)][0] }
}
export function batchCourse(second: Pick = 1, mu = 0.15, travel = boot.travel): Course {
  const gates: Course['gates'] = []
  const times: number[] = []
  for (const n of [0, 1] as const) {
    const base = withFeeder(setLipTravel(withOutput(mu), travel), n ? second : 1)
    const offset = n * stride
    const add = (g: Course['gates'][number]) =>
      gates.push({ ...g, at: g.at + offset, id: n + 1 + '/' + g.id })
    for (const g of base.gates) {
      if (g.at >= stride) break
      if (g.id.startsWith('O-')) {
        const [signal, fault] = events[n][g.at - startDrop]
        add({ ...g, signal, fault })
      } else add(g)
    }
    add({ id: 'A-home', at: stride, signal: '空托盘已回到 A 站', fault: '空托盘未归位' })
    const slice = base.times.slice(0, stride - 1)
    slice[startDrop + 1] = slice[startDrop + 8] = batchDuration[n]
    times.push(...slice, 2900)
  }
  return { gates, times, batch: stride }
}
export function batchFrame(position: number, second: Pick = 1): Stop {
  if (!(position >= 0 && position <= 2 * stride)) throw RangeError('batch travel')
  const batch: Lane = position >= stride ? 1 : 0
  const local = position - batch * stride
  let q: Stop
  if (local <= feedEnd) q = feedFrame(local, batch ? second : 1, batch)
  else if (local <= stride - 1) {
    q = outputFrame(local - feedEnd)
    const u = local - startDrop
    if (u >= 0 && u <= delivered) q.action = deposit(batch, u).action
  } else {
    const s = local - stride + 1
    q = {
      ...frame(gatherEnd),
      release: delivered,
      tray: -d.pitch * s * s * (3 - 2 * s),
      action: '空托盘直返 A 站',
    }
  }
  return { ...q, batch }
}
export function storage(n: Lane, stroke?: number) {
  const items: Part[] = []
  function add(id: string, center: XYZ, size: XYZ, paint: string) {
    center[0] += d.pitch
    items.push({ id: 'rack-' + id, group: 'rack', shape: 'box', center, size, paint })
  }
  add('base', [0, -617, 8], [300, 436, 16], 'slate')
  for (const s of [-1, 1]) {
    for (const y of [-443, -790])
      add('foot' + s + 'at' + y, [s * 94, y, -5], [42, 36, 10], 'charcoal')
    // One continuous actuator on each side. There is no rail splice
    // beneath a loaded carriage. The original trucks still ride at Z=90.
    add('axis' + s, [s * 132, -442, 82], [18, 746, 16], 'steel')
    add('motor' + s, [s * 132, -838, 82], [32, 46, 32], 'charcoal')
    for (const y of legs) add('leg' + s + 'at' + y, [s * 132, y, 45], [14, 14, 58], 'teal')
  }
  for (const lane of [0, 1] as const) {
    const y = seats[lane]
    const e =
      lane < n ? 0 : lane > n || stroke === undefined ? slide.spring : deposit(n, stroke).extension
    for (const s of [-1, 1]) add('beam' + lane + 'x' + s, [s * 40, y, 32], [16, 110, 32], 'slate')
    for (const p of outputRig(y, e)) {
      if (!/^out-(plate|socket|pad|pin)/.test(p.id)) continue
      items.push({ ...p, id: p.id + '-seat' + lane })
    }
  }
  return items
}
export function withoutOldRails(parts: Part[]) {
  return parts.filter((p) => !/^take-(leg|way)/.test(p.id))
}
export const parkedSheet = (n: Lane): XYZ => [d.pitch, seats[n], station.land]
