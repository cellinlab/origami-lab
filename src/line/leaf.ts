// A03. World millimetres, Z up. The travelling head grips the original face.
// The leaves turn OUTSIDE the sheet to reverse the sense of a crease.
import { Vector3 } from 'three'
import d from './dimensions.json' with { type: 'json' }
import { kamiGauge as t } from '../physics/kami.ts'
import { bend, creases } from '../physics/prefold.ts'
import type { Part, XYZ } from './machine.ts'
const { sin, cos, PI } = Math
export const foldStation = {
  x: -636,
  z: 132,
  reach: 39,
  outer: 150,
  lift: 195,
  head: 26,
  clearance: 18,
  pinDepth: 6,
  radius: 2,
  gauge: t,
  tray: -d.pitch,
  deck: d.deck + t / 2,
}
const f = foldStation
export const targets = [0, -PI / 2, -PI / 4, (-3 * PI) / 4]
export const labels = ['横向对角', '纵向对角', '第一条中线', '第二条中线']
export const grips = [
  [-35, -22],
  [-35, 0],
  [-35, 22],
  [0, 0],
  [35, -22],
  [35, 0],
  [35, 22],
]
export type LeafPose = {
  x: number
  z: number // centre of the sheet when flat
  hx: number
  hz: number // lower face of the travelling cup
  yaw: number
  turn: number
  away: number
  gap: number
  angle: number
  tray: boolean
  cup: boolean
  leaves: boolean
  fold: number
}
export type Node = LeafPose & { action: string; gate: string }
const home: LeafPose = {
  x: f.tray,
  z: f.deck,
  hx: f.x,
  hz: f.lift,
  yaw: 0,
  turn: 0,
  away: f.outer,
  gap: f.clearance,
  angle: 0,
  tray: true,
  cup: false,
  leaves: false,
  fold: 0,
}
export const program: Node[] = []
export const crests: number[] = []
let state = home
function go(action: string, patch: Partial<LeafPose> = {}, gate = '') {
  state = { ...state, ...patch }
  program.push({ ...state, action, gate })
}
function invert(reverse: boolean) {
  go('两块吸板退出纸边', { away: f.outer }, '退让距离不足')
  go(reverse ? '在纸外翻到上侧' : '在纸外翻回下侧', { turn: reverse ? PI : 0 })
  if (reverse) go('吸板回到折线两侧', { away: f.reach })
}
go('压笔让位，锁住托盘')
go('移向纸心', { hx: f.tray })
go('中心吸盘落下', { hz: f.deck + t / 2 })
go('中央吸附建立', { cup: true }, '中心吸盘失压')
go('托盘泄压', { tray: false })
go('提起整纸', { z: f.lift - t / 2, hz: f.lift }, '转运区未清空')
go('横移至折边台', { x: f.x, hx: f.x })
go('吸板从纸边外进入', { away: f.reach })
go('降到折边基准', { z: f.z, hz: f.z + t / 2 })
for (let i = 0; i < 4; i++) {
  if (i === 2) invert(true)
  if (i) go('纸张转位 · ' + labels[i], { yaw: targets[i], fold: i }, '纸角偏离基准')
  go(i < 2 ? '吸板从下方贴纸' : '吸板从上方贴纸', { gap: 0 })
  go('两侧真空建立', { leaves: true }, '折边吸板失压')
  go('中心吸盘泄压', { cup: false })
  go('吸盘垂直退让', { hz: f.lift })
  if (i < 2) go('悬臂退出折起区', { hx: f.tray }, '悬臂未退出')
  go(labels[i] + ' · ' + (i < 2 ? '向上折起' : '向下折起'), { angle: PI / 2 })
  crests.push(program.length)
  go(labels[i] + ' · 折回至平行', { angle: PI }, '折角未到位')
  go(labels[i] + ' · 反向展开', { angle: PI / 2 })
  go('回到同一平面', { angle: 0 }, '纸面未展开')
  if (i < 2) go('悬臂回到纸心', { hx: f.x })
  go('吸盘接触纸心', { hz: f.z + t / 2 })
  go('中心吸盘接手', { cup: true }, '中心吸盘失压')
  go('折边吸板泄压', { leaves: false })
  go('吸板分离', { gap: f.clearance })
}
invert(false)
go('恢复原纸方向', { yaw: 0 })
go('抬至转运高度', { z: f.lift - t / 2, hz: f.lift }, '转运区未清空')
go('送回原托盘', { x: f.tray, hx: f.tray })
go('整纸落座', { z: f.deck, hz: f.deck + t / 2 })
go('恢复托盘吸附', { tray: true }, '托盘未吸住')
go('释放中央吸盘', { cup: false })
go('收回吸盘', { hz: f.lift })
go('悬臂复位', { hx: f.x, fold: 0 })
go('基折结束，检查纸角', {}, '纸角偏离基准')
const axes = ['x', 'z', 'hx', 'hz', 'yaw', 'turn', 'away', 'gap', 'angle'] as const
export function leafAt(time: number) {
  if (!(time >= 0 && time <= program.length - 1)) throw RangeError('fold program')
  const i = Math.floor(time),
    a = program[i],
    b = program[Math.ceil(time)],
    u = time - i
  const q = { ...a, fold: b.fold, action: b.action, gate: b.gate }
  for (const key of axes) q[key] += u * (b[key] - a[key])
  return q
}
export const sense = (q: LeafPose) => (q.turn === PI ? -1 : 1)
// A local chart with the current crease aligned to machine X. Avoid the
// tutorial camera flip. The cell approaches from the opposite side instead.
export function profile(angle: number, s: number) {
  const L = PI * f.radius,
    w = L / 2
  if (!angle || s <= -w) return { y: s, z: 0, beta: 0 }
  const k = angle / L,
    beta = k * Math.min(L, s + w),
    tail = Math.max(0, s - w)
  return {
    y: -w + sin(beta) / k + tail * cos(beta),
    z: (2 * sin(beta / 2) ** 2) / k + tail * sin(beta),
    beta,
  }
}
export function materialPoint(q: LeafPose, p: Vector3) {
  const x = p.x * cos(q.yaw) - p.y * sin(q.yaw),
    s = p.y * cos(q.yaw) + p.x * sin(q.yaw)
  const { y, z, beta } = profile(q.angle, s),
    sg = sense(q)
  return new Vector3(q.x + x, y - sg * p.z * sin(beta), q.z + sg * z + p.z * cos(beta))
}
// Independent tutorial parametrisation for checking the same material point.
export function tutorial(q: LeafPose) {
  const { start, duration } = creases[q.fold]
  const u = Math.acos(1 - (2 * q.angle) / PI) / (2 * PI)
  return bend(start + duration * u, f.radius, t, q.fold)
}
export function bearing(q: LeafPose, side: number) {
  const { y, z } = profile(side > 0 ? q.angle : 0, side * q.away)
  const angle = q.turn + (side > 0 ? sense(q) * q.angle : 0)
  const lever = f.pinDepth + t / 2 + q.gap
  return {
    y: y + lever * sin(angle) * (q.angle ? 1 : 0),
    z: f.z + sense(q) * z - lever * cos(angle),
    angle,
  }
}
export type Block = Part & { roll: number; spin: number }
export function rig(q: LeafPose, beamHeight = 40) {
  const parts: Block[] = []
  let group = 'extension'
  const add = (
    name: string,
    center: XYZ,
    size: XYZ,
    paint = 'steel',
    shape: Part['shape'] = 'box',
    roll = 0,
    spin = 0,
  ) => {
    parts.push({ id: 'A03-' + group + '-' + name, group, center, size, paint, shape, roll, spin })
  }
  add('base', [f.x, 0, 8], [356, 350, 16], 'slate')
  add('rail-base', [-458, -207, 8], [450, 64, 16], 'slate')
  add('track', [-458, -211, 23], [432, 26, 14], 'steel')
  group = 'shuttle'
  add('foot', [q.hx, -211, 36], [46, 32, 12], 'teal')
  add('mast', [q.hx, -220, 145], [26, 14, 206], 'ivory')
  add('slide', [q.hx, -205, q.hz + beamHeight], [32, 16, 24], 'charcoal')
  add('beam', [q.hx, -91, q.hz + beamHeight], [20, 212, 14], 'teal')
  add('rotor', [q.hx, 0, q.hz + 2 + beamHeight / 2], [20, 20, beamHeight - 18], 'charcoal', 'round')
  add('hub', [q.hx, 0, q.hz + 7], [52, 52, 8], 'orange', 'round', 0, q.yaw)
  add('lip', [q.hx, 0, q.hz + 1.5], [52, 52, 3], 'dark', 'round', 0, q.yaw)
  for (const side of [-1, 1]) {
    const { y, z, angle } = bearing(q, side)
    const x = (a: number) => f.x + side * a
    group = 'drive' + side
    add('rail', [x(157), 0, 21], [18, 340, 10])
    add('foot', [x(157), y, 31], [24, 32, 10], 'teal')
    add('tower', [x(157), y, 111], [16, 20, 150], 'ivory')
    add('servo', [x(140), y, z], [18, 22, 20], 'charcoal')
    group = 'leaf' + side
    function piece(
      name: string,
      u: number,
      v: number,
      w: number,
      size: XYZ,
      paint: string,
      shape: Part['shape'] = 'box',
    ) {
      add(
        name,
        [x(u), y + v * cos(angle) - w * sin(angle), z + v * sin(angle) + w * cos(angle)],
        size,
        paint,
        shape,
        angle,
      )
    }
    piece('shaft', 104.5, 0, 0, [53, 8, 8], 'steel', 'bolt')
    piece('bridge', 0, 0, 0, [58, 12, 8], 'teal')
    for (const j of [-1, 1])
      piece('fork' + j, j * 53.5, 0, 0, [49, 68, 8], side === 1 ? 'orange' : 'teal')
    grips.forEach(([u, v], k) => piece('pad' + k, u, v, 5, [8, 8, 2], 'dark', 'round'))
  }
  return parts
}
