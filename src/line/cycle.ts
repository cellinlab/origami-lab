import { sequence as formSteps, liftAt, releaseAt, heldAt, gatherAtB, foldedAt } from './preform.ts'
import { gatherTimeline } from './gather.ts'
// Dry-run engineering coordinates in mm. Z up, X along the shuttle.
// A gate describes the measurement required in a future machine.
// None of these events reads hardware or authorizes real motion.
import d from './dimensions.json' with { type: 'json' }
import { simulate } from '../models/crane/fold.ts'
import { H, mm } from '../models/crane/pattern.ts'
import { guides, stages, stylus as tool, contactZ } from './score.ts'
import { program as leafNodes } from './leaf.ts'
export { d }
// Trace the centre of the top flap about the transverse crease. The slide
// follows short linear chords. The nozzle remains above the ideal surface.
const hinge = H * mm
const radius = hinge - d.pickY
const angle = Math.asin(d.lift / radius)
export const pickPlan = {
  hinge,
  radius,
  angle,
  rimClearance: (mm + d.pickY - d.offset) * Math.sin(Math.PI / 8) - d.cup / 2,
  chordError: radius * (1 - Math.cos(angle / (2 * d.chords))),
}
export function pickPoint(fraction: number) {
  const a = angle * fraction
  return {
    y: hinge - radius * Math.cos(a),
    z: d.hover + radius * Math.sin(a),
    paper: 8 + 1 / 3 + ((2 / 3) * Math.acos(1 - (2 * a) / Math.PI)) / Math.PI,
  }
}
// Same material vertex through both branches of the reverse fold.
// This is a clearance pass for the rounded probe, not a force command.
const neck = simulate(16)
export const tip = neck.indexOf(neck.reduce((a, b) => (a.x < b.x ? a : b)))
export const headroom = 24
export function beakPoint(paper: number) {
  const { x, y } = simulate(paper)[tip]
  return { x, y }
}
export function paperHeight(q: Stop) {
  return q.paper === 18 ? 65 : q.op >= 6 ? headroom : 0.24
}
export const stations = ['进纸与预折', '提层与收窄', '颈喙与展翼']
export const operations = [
  {
    bay: 0,
    name: '单张定位',
    steps: '01',
    tool: '分区真空台 · 顶视相机',
    gate: '分张与定位',
    detail: '单张方纸靠挡边定位，读取四角后撤挡。分张器和视觉检测待配。',
    risk: '双张或偏斜',
  },
  {
    bay: 0,
    name: '平纸预压痕',
    steps: '02–17',
    tool: 'A02 球头压笔 · Ø5 mm',
    gate: '折线复核',
    detail:
      '趁纸还平铺，先标出以后会被纸层盖住的折线。每次换线都先卸压、抬笔。山谷方向由后续折叠决定。',
    risk: '折线偏移',
  },
  {
    bay: 0,
    name: '收双正方形',
    steps: '06',
    tool: 'A04 四点吸附 · 前后独立翻转',
    gate: '四角与吸附复核',
    detail:
      '两排吸头抬起纸面并向内收。后排退出，前排带纸转平，随托盘移到 B 站。下吸座接纸后，继续侧折和顶折试验。',
    risk: '口袋翻错',
  },
  {
    bay: 1,
    name: '试提空程对照',
    steps: '09',
    tool: 'B09 吸头 · Ø8 mm',
    gate: '只提起一层',
    detail: '已移走试件。此处仅对照初版吸头的 12 mm 圆弧与教程纸形。实际托杆方案见前一工序。',
    risk: '连带下层',
    link: '?mode=kami&layers=1',
  },
  {
    bay: 1,
    name: '合拢与换面',
    steps: '10–12',
    tool: '双导指 · 换面夹具',
    gate: '折边与中线对齐',
    detail:
      '左右导指沿口袋收边，退回后换面重复，再分别收窄。这里演示导指空行程。带纸翻面见前一段。',
    risk: '叠层起皱',
  },
  {
    bay: 2,
    name: '立尾与立颈',
    steps: '13–16',
    tool: '开缝楔 · 软夹',
    gate: '颈尾分离',
    detail: '先托尾，再托颈。外侧须允许纸层滑动，当前推杆仅探位，托举机构与软夹待配。',
    risk: '尖角错层',
  },
  {
    bay: 2,
    name: '内翻鹤喙',
    steps: '17',
    tool: '圆头推杆 · 侧视测量',
    gate: '喙尖进入夹层',
    detail:
      '保持颈根，先预折再展开，沿喙尖轨迹内翻。推杆在上方试走。下层需向台面张开，架空 24 mm。进入 C 站试台看双吸头开缝与侧推。',
    risk: '喙尖带出',
    link: '?mode=warp&space=1&stack=1',
  },
  {
    bay: 2,
    name: '展翼与下料',
    steps: '18',
    tool: '对称外移 · 限力夹爪',
    gate: '成品移出',
    detail: '双指外移预留空间。展翼需要先提起纸身。夹爪和下料器待配，确认托盘清空后才能回程。',
    risk: '成品未移出',
  },
  {
    bay: 0,
    name: '双向折边',
    steps: '02–05',
    tool: 'A03 双吸板 · 转位吸盘',
    gate: '吸附与退让',
    risk: '交接失压',
    detail:
      '吸盘把同一张纸送到左侧折边台。先从下方托起两条对角，再退出纸边、翻转吸板，从上方折两条中线。每次都重新展开。',
  },
  {
    bay: 1,
    name: '预折与托杆接力',
    steps: '07–10',
    tool: 'B07 侧折 · B08 托顶 · B09 提角 · B10 翻面',
    gate: '逐层检查',
    risk: '抓取偏移',
    detail: '预折展开后只提起最上层。球头托住纸背，上吸头释放，再由托杆把纸角送向背面。',
  },
]
export const order = [0, 1, 8, 2, 9, 3, 4, 5, 6, 7]
export type Pose = { tray: number; x: number; y: number; z: number; jaw: number }
export type Stop = Pose & {
  op: number
  action: string
  gate: boolean
  paper: number
  score?: Score
  form?: number
  closing?: number
  feed?: import('./feeder.ts').Feed
  drawStroke?: number
  braceStroke?: number
  batch?: 0 | 1
  release?: number
  pressStroke?: number
  gather?: number
  leaf?: number
}
type Score = {
  index: number
  phase: 'travel' | 'touch' | 'load' | 'draw' | 'release' | 'lift' | 'done'
}
const base: Pose = { tray: -d.pitch, x: 0, y: 0, z: d.park, jaw: d.jawHome }
const route: Stop[] = []
let pose = base
function at(
  op: number,
  paper: number,
  action: string,
  patch: Partial<Pose> = {},
  gate = false,
  score?: Score,
) {
  pose = { ...pose, ...patch }
  route.push({ ...pose, op, action, gate, paper, score })
}
const park = { x: 0, y: 0, z: d.park, jaw: d.jawHome }
at(0, 1, '等待单张上料')
at(0, 1, '确认四角与单张', {}, true)
at(1, 1, '双指让位', { jaw: tool.jaw })
at(1, 1, '压笔进入工作高度', { z: tool.hover })
export const draws: number[] = []
guides.forEach(({ start, end, stage }, index) => {
  const step = (phase: Score['phase'], label: string, patch: Partial<Pose>) =>
    at(1, 1, stages[stage].name + ' · ' + label, patch, false, { index, phase })
  step('travel', '移至起点', { x: start.x, y: start.y })
  step('touch', '触纸', { z: tool.gauge })
  step('load', '压入 40 μm', { z: contactZ })
  draws.push(route.length)
  step('draw', '沿线预压', { x: end.x, y: end.y })
  step('release', '卸压', { z: tool.gauge })
  step('lift', '抬笔', { z: tool.hover })
})
at(1, 1, '压笔退回', { z: d.park }, true, { index: guides.length, phase: 'done' })
at(1, 1, '压头复位', park, false, { index: guides.length, phase: 'done' })
export const leafStart = route.length
for (const [i, node] of leafNodes.entries()) {
  at(8, 1, node.action, { jaw: tool.jaw, x: 96, y: 94 }, !!node.gate)
  route.at(-1)!.leaf = i
}
export const leafEnd = route.length - 1
export const gatherStart = route.length
export const formStart = gatherStart + gatherTimeline.length - 1
export const formEnd = formStart + formSteps.length - 1
for (const [i, [action, gate]] of gatherTimeline.entries()) {
  if (i === gatherTimeline.length - 1) {
    for (const [k, node] of formSteps.entries()) {
      at(
        9,
        6,
        node.action,
        {
          tray: node.cart,
          y: node.cart ? node.cy : node.y,
          z: (node.cart ? node.cz : node.z) - d.deck,
        },
        !!node.gate,
      )
      route.at(-1)!.form = k
    }
  }
  at(
    2,
    i < 6 ? 5 : i <= 27 ? 6 : 0,
    action,
    i < 19 ? { jaw: tool.jaw, x: 96, y: 94 } : { ...park, tray: i < 20 ? -d.pitch : 0 },
    !!gate,
  )
  route.at(-1)!.gather = i
}
export const gatherEnd = route.length - 1
at(3, pickPoint(0).paper, '对准开口角', { y: d.pickY })
at(3, pickPoint(0).paper, '吸嘴接近上层', { z: d.hover })
for (let k = 1; k <= d.chords; k++) {
  const { paper, y, z } = pickPoint(k / d.chords)
  at(3, paper, '试提 ' + Math.round(z - d.hover) + ' mm', { y, z }, k === d.chords)
}
at(3, pickPoint(1).paper, '导指靠近', { jaw: 32 })
at(3, pickPoint(1).paper, '退吸头', { z: d.park })
at(4, 9, '导指复位', park)
at(4, 9, '对称收窄', { jaw: 26 })
at(4, 9, '退回待检', park, true)
at(4, 12, '托盘移至 C 站', { tray: d.pitch })
at(5, 12, '尾侧对位', { x: 12, y: -32 })
at(5, 12, '尾侧探位', { z: 8 })
at(5, 12, '推杆退回', { z: d.park })
at(5, 14, '颈侧对位', { x: -12 })
at(5, 14, '颈侧探位', { z: 8 })
at(5, 14, '推杆退回', { z: d.park }, true)
at(6, 16, '移向颈尖', beakPoint(16))
at(6, 16, '预折上方定位', { z: headroom + 16 })
for (const t of [16.1, 16.2, 16.3, 16.4])
  at(6, t, t <= 16.2 ? '预折对位' : '展开复位', beakPoint(t))
at(6, 16.4, '对准开口', { z: headroom + 6 })
for (let k = 1; k <= 6; k++) {
  const t = 16.4 + k / 10
  at(6, t, '沿喙尖上方试走', beakPoint(t))
}
at(6, 17, '退杆并复检', { z: d.park }, true)
at(7, 17, '收指定位', { x: 0, y: 0, jaw: 32 })
at(7, 17, '双指外移', park)
at(7, 18, '展翼目标 · 等待下料', {}, true)
at(7, 0, '空托盘', { ...park })
at(7, 0, '空载回到 A 站', base)
export const path = route
export const last = path.length - 1
export const pickup = path.findIndex((s) => s.op === 3 && s.gate)
export function frame(time: number) {
  if (!Number.isFinite(time) || time < 0 || time > last) throw RangeError('outside line cycle')
  const i = Math.floor(time),
    t = time - i,
    a = path[i],
    b = path[Math.min(i + 1, last)]
  const u = t * t * (3 - 2 * t)
  const paper =
    i >= pickup - d.chords && i < pickup
      ? pickPoint((i - pickup + d.chords + u) / d.chords).paper
      : a.op === 6 && b.op === 6
        ? a.paper + (b.paper - a.paper) * u
        : t
          ? b.paper
          : a.paper
  const lerp = (k: keyof Pose) => a[k] + (b[k] - a[k]) * u
  return {
    ...(t ? b : a),
    paper,
    form: a.form !== undefined && b.form !== undefined ? a.form + u : (t ? b : a).form,
    gather:
      a.form !== undefined && b.gather !== undefined && t
        ? 28
        : a.gather !== undefined && b.gather !== undefined
          ? a.gather + u
          : (t ? b : a).gather,
    leaf: a.leaf !== undefined && b.leaf !== undefined ? a.leaf + u : (t ? b : a).leaf,
    tray: lerp('tray'),
    x: lerp('x'),
    y: lerp('y'),
    z: lerp('z'),
    jaw: lerp('jaw'),
  }
}
// Compressed preview time. Never used for actuator timing.
export function previewDelta(t: number, ms: number) {
  const target = path[Math.floor(t) + 1]
  if (target?.form !== undefined) {
    const i = target.form,
      a = formSteps[Math.max(0, i - 1)],
      b = formSteps[i]
    if (i > heldAt) {
      if (a.cart !== b.cart) return ms / (b.paper ? 4600 : 2900)
      if (a.takeY !== b.takeY) return ms / 3400
      if (a.takeZ !== b.takeZ) return ms / 1950
      if (a.cz !== b.cz) return ms / 1800
      if (a.curlK !== b.curlK) return ms / 68
      if (a.reverseK !== b.reverseK) return ms / 110
      if (a.angle !== b.angle) return ms / 4100
      if (i > gatherAtB && i <= foldedAt) return ms / 45
      if (a.axis !== b.axis || a.receiver !== b.receiver) return ms / 1550
      return ms / (b.gate ? 980 : 860)
    }
    if (i > liftAt)
      return ms / (i > releaseAt && i <= heldAt ? 48 : b.ballY !== a.ballY ? 1050 : 740)
    return ms / (a.k !== b.k ? (b.step === 9 ? 105 : 61) : b.gate ? 480 : 720)
  }
  if (target?.gather !== undefined) {
    const k = target.gather
    return (
      ms /
      (k >= 7 && k <= 11
        ? 1250
        : k === 20 || k === 26
          ? 1600
          : k === 17 || k === 18
            ? 1200
            : target.gate
              ? 580
              : 730)
    )
  }
  if (target?.leaf !== undefined) {
    const node = leafNodes[target.leaf],
      prev = leafNodes[Math.max(0, target.leaf - 1)]
    const moving = node.angle !== prev.angle || node.turn !== prev.turn || node.yaw !== prev.yaw
    return (
      ms /
      (moving
        ? 1030
        : node.gate || node.cup !== prev.cup || node.leaves !== prev.leaves
          ? 460
          : 730)
    )
  }
  const next = target?.score
  if (next?.phase === 'done') return ms / 600
  return (
    ms /
    (next
      ? next.phase === 'draw'
        ? 225 + guides[next.index].length * 3
        : next.phase === 'travel'
          ? 165
          : 72
      : 800)
  )
}
export function head(q: Stop, bay: number) {
  const stationX = (bay - 1) * d.pitch
  const active = stationX === q.tray
  return {
    x: stationX + (active ? q.x : 0),
    y: active ? q.y : 0,
    z: d.deck + (active ? q.z : d.park),
  }
}
export function advance(time: number, delta: number, fault: number) {
  const next = Math.min(last, time + delta)
  const halt = path.findIndex((s, i) => s.op === fault && s.gate && i >= time && i <= next)
  return { time: halt < 0 ? next : halt, halt: halt >= 0 }
}
