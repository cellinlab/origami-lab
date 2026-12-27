// B09 to B10. Carry the same closed sheet in a rotor about local +Y.
// The hands follow marked material as the petal folds, then lock for the flip.
import { Vector3 as V } from 'three'
import type { Kami } from '../physics/kami.ts'
import { kamiGauge } from '../physics/kami.ts'
import { d } from './cycle.ts'
import {
  cell,
  actions,
  beats,
  cursor as pickupCursor,
  fixture as f,
  program,
  type Drive,
} from './handoff.ts'
import type { Part, XYZ } from './machine.ts'

export const rig = {
  turnZ: 128,
  landZ: 66,
  foldZ: 48,
  rail: 74,
  frontY: -32,
  rearY: 64,
  ball: 1.8,
  withdraw: 52,
}
export const steps = [
  ['托杆承载', '提角到达背面。下吸座仍在支撑，四组夹指从纸边以外等待。'],
  ['伸入夹指', '前侧沿两条外边进给，后侧上下分开越过卷起的纸边。'],
  ['四点夹持', '四对软球分别贴住同一张纸的两面，检查夹力后才可退杆。'],
  ['退托杆', '球头先上抬，再向前抽回。上吸盘沿龙门移到旋转区域以外。'],
  ['释放下吸座', '夹指锁住纸，吸口泄压，整张纸抬高 12 mm，腾出下折空间。'],
  ['跟随收折', '四对夹指跟随原纸上的四个点。纸层仍有拱起，尚未完全压平。'],
  ['升到翻面高度', '确认托杆退清、滑座到位，再整体抬升。此后夹指相对纸张锁定。'],
  ['翻面 180°', '绕纵轴翻面，原来的纸背朝上。开口仍指向前端，翻起的纸角仍指向后端。'],
  ['接纸座升起', '翻面到位后，前吸座伸高，后吸座在已折纸角下面等待。'],
  ['双座接纸', '降低转架，前吸座接住底页，后吸座托住第一只纸角。两路吸附须分别确认。'],
  ['撤出夹具', '先张开再横向退出，让出背面。纸停在两处支撑上，等待背面预折。'],
] as const
export const gates = [
  { at: 2, reason: '夹持不足', hold: '托杆和下吸座继续支撑，禁止抽杆。' },
  { at: 3, reason: '托杆未退清', hold: '保留下吸座，禁止提升转架。' },
  { at: 6, reason: '升程不足', hold: '锁住翻转轴，不得带纸转动。' },
  { at: 7, reason: '翻面偏位', hold: '保持四点夹持，禁止接纸座升起。' },
  { at: 9, reason: '后座未吸住', hold: '保持夹指闭合，禁止下料或转运。' },
]
export const times = [0, 1.6, 2.8, 6.8, 8.2, 15.5, 18, 24, 25.4, 27.4, 30]
export const marks = [0, 1, 2, 6, 7, 133, 134, 135, 136, 137, 139]
export function advance(t: number, delta: number, fault: number) {
  const end = Math.min(times.at(-1)!, t + delta)
  const halt = times[gates[fault]?.at]
  return halt >= t && halt <= end ? { time: halt, stop: true } : { time: end, stop: false }
}
export function cursor(t: number) {
  const step = times.findIndex((x) => x >= t)
  if (step < 0 || t < 0) throw RangeError('turnover time')
  if (!step) return { index: 0, step }
  const i = step - 1,
    m = marks[step] - marks[i],
    s = (t - times[i]) / (times[step] - times[i])
  const smooth = (u: number) => u * u * (3 - 2 * u)
  return {
    index: marks[i] + (m === 126 ? m * smooth(s) : Math.floor(s * m) + smooth((s * m) % 1)),
    step,
  }
}
export const grips = [
  { wing: true, row: 17, col: 34, offset: 10, length: 59, open: 9 },
  { wing: false, row: 60, col: 221, offset: 6.5, length: 35, open: 6 },
]
type Grip = { wing: boolean; side: number; point: V; ends: V[] }
export type Transfer = { drive: Drive; angle: number; height: number; seat: number; hands: Grip[] }
export function turnaround(sheet: Kami, base = program(sheet)) {
  const hold = base.marks[7]
  if (base.nodes[hold].k !== 384 || sheet.count !== 510) throw Error('unexpected B09 sheet')
  const marksCache = new Map<number, { point: V; normal: V }[]>()
  function targets(k: number) {
    if (!marksCache.has(k)) {
      const state = sheet.at(k / sheet.count)
      marksCache.set(
        k,
        grips.flatMap(({ row, col }) =>
          [-1, 1].map((side) => {
            // Same u,v grid and crease parity as grid(224).
            const a = state.frame(
              new V(side * (col - row), col + row - f.samples, 0).multiplyScalar(
                150 / (Math.SQRT2 * f.samples),
              ),
            )
            return {
              point: a.center,
              normal: a.normal.clone().multiplyScalar(Math.sign(a.normal.z)),
            }
          }),
        ),
      )
    }
    return marksCache.get(k)!
  }
  function node(i: number): Transfer {
    if (!Number.isInteger(i) || i < 0 || i > 139) throw RangeError('turnover node')
    const k = 384 + Math.min(126, Math.max(0, i - 7))
    const drive = { ...base.nodes[hold + Math.min(3, Math.max(0, i - 2))], k }
    if (i >= 6) drive.y = -95
    const angle = i >= 135 ? Math.PI : 0
    const height = i < 7 ? f.datum : i < 134 ? rig.foldZ : i < 137 ? rig.turnZ : rig.landZ
    const seat = i < 136 ? f.lowerSeat : 60.7
    const hands = targets(k).map(({ point, normal }, j) => {
      const g = grips[Math.floor(j / 2)]
      const side = j % 2 ? 1 : -1
      const ends = [-1, 1].map((sign) => {
        const p = point.clone().addScaledVector(normal, sign * (rig.ball + kamiGauge / 2))
        if (i < 2 || i >= 138) p.z += sign * g.open
        if (i === 0 || i === 139) p.x += side * (rig.withdraw - Math.abs(point.x))
        return p
      })
      return { wing: g.wing, side, point, ends }
    })
    return { drive, angle, height, seat, hands }
  }
  const nodes = Array.from({ length: 140 }, (_, i) => node(i))
  function at(index: number): Transfer {
    if (!Number.isFinite(index) || index < 0 || index > 139) throw RangeError('transfer')
    const a = nodes[Math.floor(index)],
      b = nodes[Math.ceil(index)],
      u = index % 1
    const mix = (a: number, b: number) => a + (b - a) * u
    const drive = {
      ...base.at(hold + Math.min(3, Math.max(0, index - 2))),
      k: mix(a.drive.k, b.drive.k),
      y: mix(a.drive.y, b.drive.y),
    }
    return {
      angle: mix(a.angle, b.angle),
      height: mix(a.height, b.height),
      seat: mix(a.seat, b.seat),
      drive,
      hands: a.hands.map((h, j) => ({
        ...h,
        point: h.point.clone().lerp(b.hands[j].point, u),
        ends: h.ends.map((p, l) => p.clone().lerp(b.hands[j].ends[l], u)),
      })),
    }
  }
  const start = base.marks[7]
  const all = [...base.nodes.slice(0, start).map((drive) => ({ ...nodes[0], drive })), ...nodes]
  function sample(index: number) {
    return index < start ? { ...nodes[0], drive: base.at(index) } : at(index - start)
  }
  function locate(t: number) {
    if (t < beats[7]) return pickupCursor(base, t)
    const mark = stops.indexOf(t)
    const c = cursor(mark < 7 ? t - beats[7] : times[mark - 7])
    return { step: c.step + 7, index: c.index + start }
  }
  return { nodes, at, start, all, sample, locate }
}
export type TurnPlan = ReturnType<typeof turnaround>
export const rotating = (p: Part) => p.group.startsWith('turn-')
// Parts on the moving frame are specified in rotor coordinates. Other parts
// use the existing machine frame, including the 44 mm deck offset.
export function turnParts(q: Transfer) {
  const list = cell(q.drive).filter((p) => !['handoff-post', 'handoff-lower'].includes(p.id))
  function add(
    group: string,
    id: string,
    center: XYZ,
    size: XYZ,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    list.push({ id: group + '-' + id, group, center, size, paint, shape })
  }
  const z = d.deck + q.height
  add('tower', 'base', [0, 150, 22], [54, 38, 12], 'slate')
  add('tower', 'column', [0, 150, 114], [36, 22, 172], 'ivory')
  add('tower', 'lift', [0, 130, z], [34, 18, 32], 'teal')
  add('tower', 'axle', [0, 111.5, z], [16, 19, 16], 'steel', 'wheel')
  add('turn-cradle', 'cross', [0, 98, 0], [156, 8, 12], 'teal')
  for (const s of [-1, 1])
    add('turn-cradle', 'rail' + s, [s * rig.rail, 28, 0], [8, 132, 8], 'slate')
  list.push(...fingerParts(q.hands))
  const z0 = d.deck
  // Four nested plunger sections, 20.5 mm collapsed. Moving sections
  // slide inside each other. The solid volumes here bound their exposed lengths.
  for (let j = 0; j < 4; j++) {
    const h = (q.seat - f.lowerSeat) / 3
    const w = 15 - j * 2
    add(
      'socket',
      'plunger' + j,
      [0, rig.frontY, z0 + (j ? f.lowerSeat + h * (j - 0.5) : (4 + f.lowerSeat) / 2)],
      [w, w, j ? h : f.lowerSeat - 4],
      'steel',
      'round',
    )
  }
  add('socket', 'cup', [0, rig.frontY, z0 + q.seat + 4], [8, 8, 8], 'dark', 'round')
  add('catch', 'foot', [0, rig.rearY, z0 + 2], [22, 22, 4], 'teal')
  add('catch', 'post', [0, rig.rearY, z0 + 21.25], [10, 10, 34.5], 'steel', 'round')
  add('catch', 'cup', [0, rig.rearY, z0 + 41.75], [4, 4, 6.5], 'dark', 'round')
  return list
}
export function axis(q: Transfer) {
  return new V(0, 0, d.deck + q.height)
}
export function world(q: Transfer, p: V) {
  return p
    .clone()
    .applyAxisAngle(new V(0, 1, 0), q.angle)
    .add(axis(q))
}

export const sequence = [...actions.slice(0, 7), ...steps]
export const stops = [...beats.slice(0, 7), ...times.map((t) => t + beats[7])]
export const offset = beats[7]

// Both the isolated bench and the shared machine use these identical
// four end effectors. Coordinates are local to the rotary shaft.
export function fingerParts(hands: Grip[], frontLength = grips[1].length, frontGuide = 62) {
  const list: Part[] = []
  function add(
    group: string,
    id: string,
    center: XYZ,
    size: XYZ,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    list.push({ id: group + '-' + id, group, center, size, paint, shape })
  }
  hands.forEach((h, j) => {
    const g = grips[Math.floor(j / 2)],
      s = h.side,
      grp = 'turn-' + j
    const cy = h.point.y
    add(grp, 'mast', [66 * s, cy - 9, h.wing ? 29 : -3], [8, 6, h.wing ? 58 : 38], 'teal')
    h.ends.forEach((p, t) => {
      const a = t ? 1 : -1
      const level = p.z + a * g.offset,
        length = g.wing ? g.length : frontLength
      add(
        grp,
        'bearing' + t,
        [(h.wing ? 62 : frontGuide) * s, cy - 0.5, level],
        [8, 11, 6],
        'orange',
      )
      add(grp, 'rod' + t, [p.x + (s * length) / 2, p.y, level], [length, 3, 3], 'steel', 'bolt')
      add(
        grp,
        'stem' + t,
        [p.x, p.y, p.z + (a * g.offset) / 2],
        [2, 2, g.offset],
        'charcoal',
        'round',
      )
      add(grp, 'pad' + t, p.toArray(), [3.6, 3.6, 3.6], 'teal', 'ball')
    })
  })
  return list
}
