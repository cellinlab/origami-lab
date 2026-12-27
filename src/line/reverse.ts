import { blend, fixture, type Drive } from './handoff.ts'
import { d } from './cycle.ts'
import { type ReversePath, landing, stroke, lipOffset } from './reversePath.ts'
import {
  stops as turnStops,
  sequence as turnSteps,
  gates as turnGates,
  type Transfer,
  type TurnPlan,
} from './turnover.ts'

// At the double landing branch before the original four-jaw release.
// Keep the two side contacts until another fixture can take their load.
export const dockIndex = 378,
  startStep = 16
const tail = [
  [2, 2.4, '保留两侧夹持', '只松开后面两对夹指。后吸座托住第一只纸角，左右两边仍然锁紧。'],
  [3, 1.8, '对准背面纸角', '上吸头从前端移到露出的纸角上方。此时两只接纸座仍在吸持。'],
  [4, 2.5, '上吸头贴纸', '吸口贴合纸面，先保持常压。前座和上吸头接触的是同一页纸。'],
  [5, 1, '前座泄压', '确认两侧夹指和后座承载。前座先通大气，残余负压会阻止上吸头启动。'],
  [6, 1, '背面吸附', '前座保持常压。上吸头建立负压，确认吸住才允许前座下降。'],
  [7, 1.6, '前座降下', '前座缩回 36.2 mm，留出正面进杆通道。确认到底后才允许试提。'],
  [
    7 + stroke,
    4.2,
    '试提背面单页',
    '吸头沿前后方向随纸移动，试提约 9 mm。检查第一只纸角和两侧夹点仍在原位。',
  ],
  [9 + stroke, 2.8, '托杆再次送入', '先在纸外升到等待高度，再伸到纸角下方。杆身避开已降下的前座。'],
  [10 + stroke, 1.2, '球头接力', '托杆上升，球头贴住纸背。确认承载后，上吸头才可泄压。'],
  [11 + stroke, 1, '上吸头泄压', '保持球头高度，等吸口恢复常压，避免抬头时带走纸角。'],
  [
    13 + stroke,
    3.4,
    '背面换手完成',
    '上吸头升起并退回。此处只完成试提和支撑交接，背面预折和内收仍待验证。',
  ],
] as const
export const actions = [
  ...turnSteps.slice(0, startStep + 1),
  ...tail.map(([, , name, detail]) => [name, detail]),
]
export const stops = turnStops.slice(0, startStep + 1)
for (const [, seconds] of tail) stops.push(Math.round((stops.at(-1)! + seconds) * 10) / 10)
export const gates = [
  ...turnGates.map((g) => ({ ...g, at: g.at + 7, fault: g.reason })),
  { at: 19, fault: '侧夹松动', hold: '双座继续吸住，禁止前座泄压。' },
  { at: 20, fault: '前座残留负压', hold: '上吸头保持常压，禁止两面同时拉纸。' },
  { at: 21, fault: '背面未吸住', hold: '前座保持支撑高度，禁止落座回缩和提角。' },
  { at: 22, fault: '前座未降到底', hold: '保持吸头高度，锁住托杆，防止撞座。' },
  { at: 23, fault: '邻层移动', hold: '保持当前纸形，禁止送入托杆。' },
  { at: 25, fault: '托杆未承载', hold: '上吸头保持吸附，禁止离开。' },
  { at: 26, fault: '上吸头未泄压', hold: '保持球头与上吸头位置，禁止撤离。' },
]
export function advance(t: number, dt: number, fault: number) {
  const end = stops.at(-1)!
  if (!(t >= 0 && t <= end && dt >= 0 && Number.isFinite(dt))) throw RangeError('bad time')
  const halt = stops[gates[fault]?.at]
  return halt >= t && halt <= t + dt
    ? { time: halt, halt: true }
    : { time: Math.min(end, t + dt), halt: false }
}
export function supports(i: number) {
  return {
    upper: i >= dockIndex + 6 && i < dockIndex + 11 + stroke,
    front: i < dockIndex + 5,
    rear: true,
    sides: true,
    probe: i >= dockIndex + 10 + stroke,
  }
}
export function reversePlan(base: TurnPlan, path: ReversePath) {
  const down = base.all[dockIndex]
  if (down.angle !== Math.PI || down.drive.k !== landing || base.start + 137 !== dockIndex)
    throw Error('bad transfer')
  const all = base.all.slice(0, dockIndex + 1)
  for (const q of base.all.slice(dockIndex + 1)) {
    all.push({ ...q, hands: q.hands.map((h, j) => (h.wing ? h : down.hands[j])) })
  }
  function push(drive: Partial<Drive> = {}, seat?: number) {
    const q = all.at(-1)!
    all.push({ ...q, drive: { ...q.drive, ...drive }, seat: seat ?? q.seat })
  }
  function tool(k: number) {
    const { upper, lower } = path.pose(k)
    return { k: landing + k, upper, back: lower, y: upper.y, z: upper.z - lipOffset }
  }
  const start = tool(0)
  push({ ...start, z: d.park })
  push(start)
  push()
  push()
  push({}, fixture.lowerSeat)
  for (let k = 1; k <= stroke; k++) push(tool(k))
  const { ball } = path.pose(stroke)
  push({ ballZ: ball.z - 7 })
  push({ ballY: ball.y })
  push({ ballZ: ball.z })
  push()
  push({ z: d.park })
  push({ y: -95 })
  const nodes = all.slice(base.start)
  function sample(i: number): Transfer {
    if (!(i >= 0 && i <= all.length - 1)) throw RangeError('reverse index')
    if (i <= dockIndex) return base.sample(i)
    const a = all[Math.floor(i)],
      b = all[Math.ceil(i)],
      u = i % 1
    return {
      ...a,
      seat: a.seat + (b.seat - a.seat) * u,
      drive: blend(a.drive, b.drive, u),
      hands: a.hands.map((h, j) => ({
        ...h,
        ends: h.ends.map((p, l) => p.clone().lerp(b.hands[j].ends[l], u)),
      })),
    }
  }
  function locate(t: number) {
    if (t <= stops[startStep]) return base.locate(t)
    const step = stops.findIndex((v) => v >= t)
    if (step < 0) throw RangeError('reverse time')
    const i = step - startStep - 1,
      a = i ? tail[i - 1][0] : 0,
      b = tail[i][0]
    const u = (t - stops[step - 1]) / (stops[step] - stops[step - 1])
    const ease = (s: number) => s * s * (3 - 2 * s)
    const s = u * (b - a)
    return {
      step,
      index: dockIndex + a + (b - a === stroke ? stroke * ease(u) : Math.floor(s) + ease(s % 1)),
    }
  }
  return {
    nodes,
    all,
    sample,
    locate,
    at: (i: number) => sample(base.start + i),
    start: base.start,
    path,
  }
}
