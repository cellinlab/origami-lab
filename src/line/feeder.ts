// A01 extends the A03 shuttle to the left of the folding bay. Machine mm.
// The height of the next pick is set by the stock, not the receiving tray.
import { foldStation as f, program, type LeafPose } from './leaf.ts'
import { path, type Stop } from './cycle.ts'
import type { Part, XYZ } from './machine.ts'
import type { Course, Request } from './controller.ts'

export const magazine = {
  x: -956,
  deck: 44,
  count: 12,
  forkZ: 76,
  reach: 36,
  guideXY: 58,
  guideR: 6.5,
  thickness: f.gauge,
}
const m = magazine
export const top = m.deck + m.count * m.thickness
export const single = { min: 55, max: 90 } // virtual acceptance window, µm
export type Pick = 1 | 2
export type Feed = {
  arm: LeafPose
  head: Stop
  fork: number
  plies: Pick
  action: string
  fault: string
  duration: number
}
function build(plies: Pick, used = 0) {
  const top = m.deck + (m.count - used) * m.thickness
  let arm = { ...program[0], tray: false, x: m.x, z: top - (m.thickness * plies) / 2 }
  let head = path[0]
  let fork = 0
  const list: Feed[] = []
  function step(
    action: string,
    fault: string,
    duration: number,
    change: Partial<LeafPose> = {},
    axes: Partial<Stop> = {},
    extension = fork,
  ) {
    arm = { ...arm, ...change }
    head = { ...head, ...axes }
    fork = extension
    list.push({ arm, head, fork, plies, action, fault, duration })
  }
  step('纸仓待取 · 托盘空闲', '', 0)
  step('确认有纸、托盘空闲和测厚叉退清', '纸仓或接纸区未就绪', 1100)
  step('压笔与导指让位', '压笔未让位', 1500, {}, { x: 96, y: 94, jaw: 110 })
  step('转运吸盘移向纸仓', '吸盘未对准纸仓', 2700, { hx: m.x })
  step('下降到纸堆顶面', '吸盘未落座', 1900, { hz: top })
  step('建立中心吸附', '取纸负压不足', 1100, { cup: true })
  step('试提至测厚高度', '纸角未离堆', 1600, {
    hz: m.forkZ,
    z: m.forkZ - (m.thickness * plies) / 2,
  })
  step('测厚叉伸入左纸角', '测厚叉未到位', 1500, {}, {}, m.reach)
  step('核对单张厚度', '测厚信号丢失', 2200)
  if (plies !== 1) return list
  step('测厚叉退出', '测厚叉未退清', 1400, {}, {}, 0)
  step('提升到横移高度', '转运高度不足', 1900, { hz: f.lift, z: f.lift - m.thickness / 2 })
  step('越过折边台送往 A 站', '送纸未到位', 5100, { hx: f.tray, x: f.tray })
  step('方纸落到主托盘', '纸面未落平', 2100, { hz: f.deck + m.thickness / 2, z: f.deck })
  step('托盘接手并确认吸附', '托盘接纸失压', 1200, { tray: true })
  step('中央吸盘泄压', '中央吸盘未释放', 900, { cup: false })
  step('吸盘抬离纸面', '吸盘未升起', 1700, { hz: f.lift })
  step('转运悬臂退回折边台', '悬臂未离开压痕区', 2800, { hx: f.x })
  step('压笔与导指回到初位', '上料后未复位', 1500, {}, path[0])
  return list
}
export const weighAt = 8
export const feeder = build(1)
export const feedEnd = feeder.length - 1
// A double may never be taken through the fork or delivered as one sheet.
const doubles = build(2)
const second = [build(1, 1), build(2, 1)]

export function feedAt(t: number, plies: Pick = 1, used: 0 | 1 = 0): Feed {
  if (plies !== 1 && plies !== 2) throw RangeError('invalid plies')
  const nodes = used ? second[plies - 1] : plies === 1 ? feeder : doubles
  if (!Number.isFinite(t) || t < 0 || t > nodes.length - 1) throw RangeError('unverified feed')
  const a = nodes[Math.floor(t)],
    b = nodes[Math.ceil(t)],
    s = t % 1
  const mix = (x: number, y: number) => x + s * s * (3 - 2 * s) * (y - x)
  const arm = { ...a.arm },
    head = { ...a.head }
  for (const k of ['hx', 'hz', 'x', 'z'] as const) arm[k] = mix(a.arm[k], b.arm[k])
  for (const k of ['x', 'y', 'jaw'] as const) head[k] = mix(a.head[k], b.head[k])
  return { ...b, arm, head, fork: mix(a.fork, b.fork) }
}
export function withFeeder(course: Course, plies: Pick = 1): Course {
  if (course.prefix || (plies !== 1 && plies !== 2)) throw RangeError('feed setup')
  const gates: Request[] = feeder.slice(1).map(({ action, fault }, i) => ({
    id: 'F-' + (i + 1),
    at: i + 1,
    signal: action,
    fault,
    ...(i + 1 === weighAt ? { caliper: { um: plies * m.thickness * 1000, ...single } } : {}),
  }))
  return {
    ...course,
    prefix: feedEnd,
    gates: gates.concat(course.gates.map((g) => ({ ...g, at: g.at + feedEnd }))),
    times: feeder
      .slice(1)
      .map((n) => n.duration)
      .concat(course.times),
  }
}

export function feedRig(extension = 0): Part[] {
  const parts: Part[] = []
  function add(id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') {
    center[0] += m.x
    parts.push({ id: 'A01-' + id, group: 'feed', center, size, paint, shape })
  }
  add('base', [-28, 0, 8], [340, 350, 16], 'slate')
  // These meet the existing rail-base and track at X=-683 and -674.
  add('apron', [112, -207, 8], [322, 64, 16], 'slate')
  add('rail', [119, -211, 23], [326, 26, 14], 'steel')
  add('table', [0, 0, 40], [232, 232, 8], 'ivory')
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      add('foot' + [x, y], [x * 96, y * 96, 26], [20, 20, 20], 'teal')
      add(
        'guide' + [x, y],
        [x * m.guideXY, y * m.guideXY, 50],
        [m.guideR * 2, m.guideR * 2, 12],
        'teal',
        'round',
      )
    }
  add('way', [-159, 0, 21], [72, 22, 10], 'steel')
  const u = -171 + extension
  add('slide', [u, 0, 30], [22, 24, 8], 'orange')
  add('post', [u, 0, 65], [10, 14, 62], 'teal')
  for (const s of [-1, 1]) {
    add('arm' + s, [u + 26.5, 0, m.forkZ + s * 16], [43, 14, 8], 'teal')
    add('sensor' + s, [u + 42, 0, m.forkZ + s * 10], [8, 8, 4], 'orange', 'round')
  }
  return parts
}
export function feedFrame(t: number, plies: Pick, used: 0 | 1 = 0): Stop {
  const feed = feedAt(t, plies, used)
  return { ...feed.head, feed, action: feed.action, gate: !!feed.fault, paper: 1 }
}
