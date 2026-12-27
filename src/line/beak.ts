// Local neck frame in mm. Tool coordinates are spatial targets, not material labels.
import { Vector3 as V } from 'three'
import type { spaceMesh } from '../physics/space.ts'
import { headroom } from './cycle.ts'
export type Neck = ReturnType<typeof spaceMesh>
export const actions = [
  ['颈部对位', '上下吸头从外侧接近距尖角 40 mm 的两页，先确认两路都吸住。'],
  ['夹住喙尖', '侧夹指从右侧靠近，两颗软球夹住尖端。吸头保持颈部。'],
  ['压出折痕', '夹指绕横向折带转动，让尖端向上翻。球头推杆仍在后方。'],
  ['原路展开', '夹指沿原轨迹返回。先释放预折，才能打开颈部。'],
  ['退开夹指', '先张开夹指，再沿横向退出，给翻转中的纸层留出通道。'],
  ['双面开缝', '两只吸头向相反方向转开，露出中缝。确认开口后才允许进杆。'],
  ['球头接触', '保持开口，推杆沿纵向接近中缝外侧。球心距中缝目标 1.60 mm。'],
  ['侧推内翻', '推杆一边前进一边横移。吸头随两页回合，保留纸厚模型中的残余开口。'],
  ['退杆复检', '吸头保持，沿纵向退出球头。停在复检位，未模拟松开后的回弹。'],
] as const
export const marks = [0, 3, 63, 123, 125, 149, 150, 210, 211]
export const times = [0, 1.8, 5.4, 8.4, 10, 12.5, 13.7, 18.5, 20]
export const gates = [
  { at: 1, reason: '吸附不足', hold: '保持夹指张开，重新检查两路真空。' },
  { at: 4, reason: '夹指未退', hold: '禁止开缝，确认两颗夹球均退开。' },
  { at: 5, reason: '开口不足', hold: '推杆留在后方，检查两页是否分开。' },
  { at: 6, reason: '推力异常', hold: '中止侧推，保持颈部支撑并检查中缝位置。' },
  { at: 8, reason: '退杆带纸', hold: '禁止放开吸头和转运，复核折喙位置。' },
]
export function advance(t: number, dt: number, fault: number) {
  const end = Math.min(times.at(-1)!, t + dt)
  const limit = times[gates[fault]?.at]
  return limit >= t && limit <= end ? { t: limit, halt: true } : { t: end, halt: false }
}
export function cursor(t: number) {
  const step = times.findIndex((b) => b >= t)
  if (step < 0 || t < 0) throw RangeError('outside C17 cycle')
  if (step === 0) return { step, index: 0 }
  const a = step - 1,
    u = (t - times[a]) / (times[step] - times[a])
  return { step, index: marks[a] + (marks[step] - marks[a]) * u }
}
export function key(i: number) {
  if (!Number.isInteger(i) || i < 0 || i > marks.at(-1)!) throw RangeError('C17 node')
  const k =
    264 +
    Math.min(120, Math.max(0, i - 3)) +
    Math.min(24, Math.max(0, i - 125)) +
    Math.min(60, Math.max(0, i - 150))
  return { k, grip: i >= 3 && i <= 123, park: i <= 1 || i >= 125, seek: i >= 150 && i <= 210 }
}
const X = new V(1, 0, 0),
  Y = new V(0, 1, 0),
  rear = new V(-1.38, -1, 0).normalize()
const at = (p: V, n: V, d: number) => p.clone().addScaledVector(n, d)
function sample(mesh: Float32Array, row: number, col: number) {
  const id = row * 245 + col
  const point = new V().fromArray(mesh, 3 * id)
  const normal = point
    .clone()
    .sub(new V().fromArray(mesh, 3 * id + mesh.length / 2))
    .normalize()
  point.z += headroom
  return { point, normal }
}
export function tools(sheet: Neck) {
  const cache = new Map<number, Float32Array>()
  function mesh(k: number) {
    if (!cache.has(k)) {
      if (cache.size >= 6) cache.delete(cache.keys().next().value!)
      cache.set(k, sheet.frame(k).positions)
    }
    return cache.get(k)!
  }
  const start = mesh(264),
    opened = mesh(408)
  function node(i: number) {
    const { k, grip, park, seek } = key(i)
    const paper = mesh(k)
    const pads = [82, 162].map((j) => {
      const { point, normal } = sample(paper, 190, j)
      const face = at(point, normal, i === 0 ? 3 : 0)
      return { face, joint: at(face, normal, 6) }
    })
    const jaws = [82, 162].map((j) => {
      const { point, normal } = sample(k <= 384 ? paper : start, 15, j)
      return at(at(point, normal, grip ? 1.5 : 4.5), X, park ? 14 : 0)
    })
    const { point, normal } = sample(k >= 408 ? paper : opened, 40, 122)
    const ball = at(point, normal, 1.6)
    if (!seek) ball.y = 23
    return { k, pads, jaws, ball, point, normal }
  }
  function read(index: number) {
    const i = Math.floor(index),
      t = index - i
    const a = node(i)
    if (!t) return a
    const b = node(i + 1)
    a.k += (b.k - a.k) * t
    a.ball.lerp(b.ball, t)
    a.jaws.forEach((p, j) => p.lerp(b.jaws[j], t))
    a.pads.forEach((p, j) => {
      p.face.lerp(b.pads[j].face, t)
      p.joint.lerp(b.pads[j].joint, t)
    })
    a.point.lerp(b.point, t)
    a.normal.lerp(b.normal, t)
    return a
  }
  return { node, mesh, read }
}
export type Pose = ReturnType<ReturnType<typeof tools>['node']>
type Tone = 'steel' | 'grey' | 'teal' | 'gold' | 'ink' | 'base'
export type Part = { id: string; tone: Tone; a: V; b: V; r: number; size?: V; group: string }
export function pieces(q: Pose) {
  const parts: Part[] = []
  function rod(id: string, group: string, a: V, b: V, r: number, tone: Tone = 'steel') {
    parts.push({ id, group, a, b, r, tone })
  }
  function box(
    id: string,
    group: string,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    tone: Tone,
  ) {
    const a = new V(x, y, z)
    parts.push({ id, group, a, b: a, r: 0, tone, size: new V(w, d, h) })
  }
  box('plate', 'table', 0, 10, -2.5, 152, 152, 5, 'base')
  const { x, y } = q.ball,
    cy = y + 44
  for (const j of [0, 1]) {
    const side = j === 0 ? 'lo' : 'hi',
      arm = 'arm-' + side,
      jaw = 'jaw-' + side
    const { face, joint } = q.pads[j]
    const back = at(joint, rear, 38)
    rod('pad-' + side, arm, face, face.clone().lerp(joint, 1 / 3), 1.45, 'teal')
    rod('stem-' + side, arm, face.clone().lerp(joint, 1 / 3), joint, 0.95, 'ink')
    rod('pivot-' + side, arm, joint, joint, 1.55, 'gold')
    rod('arm-' + side, arm, joint, back, 1.1)
    rod('inlet-' + side, arm, at(back, rear, -6), back, 2.25, 'teal')
    box('block-' + side, arm, back.x - 2.5, back.y, back.z, 9, 6, 6, 'teal')
    const p = q.jaws[j]
    rod('finger-' + side, jaw, p, p, 1.5, 'teal')
    rod('pin-' + side, jaw, p, at(p, X, 26), 0.8)
    rod('collar-' + side, jaw, at(p, X, 20), at(p, X, 26), 1.48, 'ink')
    const rx = 20 * j
    rod('track-' + side, 'track', new V(rx, 23, 9), new V(rx, 82, 9), 2)
    box('end-' + side, 'track', 10, j ? 79 : 26, 7, 34, 6, 14, 'grey')
    rod(
      'cross-' + side,
      'slide',
      new V(-2, cy + (j ? 3 : -3), 17),
      new V(22, cy + (j ? 3 : -3), 17),
      1.5,
    )
    box('ear-' + side, 'slide', j ? 21 : -1, cy, 17, 4, 12, 6, 'grey')
  }
  // Both suction heads share an XY stage, with opposed vertical slides.
  const back = at(q.pads[0].joint, rear, 38)
  box('arm-bed', 'support', -56, -33, 2, 26, 26, 4, 'grey')
  box('arm-Y', 'support-Y', -56, back.y, 5.5, 26, 10, 3, 'ink')
  box('arm-X', 'support-X', back.x - 9, back.y, 8, 8, 9, 2, 'teal')
  box('arm-Z', 'support-X', back.x - 9, back.y, 24.5, 4, 6, 31, 'steel')
  // The spindle both slides axially and rolls in the Z saddle.
  const mid = q.jaws[0].clone().lerp(q.jaws[1], 0.5)
  const hub = at(mid, X, 26)
  rod('fork', 'bridge', hub, at(hub, X, 1.25), 6.5, 'teal')
  rod('spindle', 'bridge', at(hub, X, 1.25), at(hub, X, 30), 1.65)
  box('jaw-bed', 'jaw-bed', 61, 0, 3, 12, 40, 6, 'grey')
  box('jaw-Y', 'jaw-Y', 61, mid.y, 8, 10, 11, 4, 'ink')
  for (const s of [-1, 1]) box('jaw-post' + s, 'jaw-Y', 61, mid.y + 4.5 * s, 27, 10, 2, 34, 'steel')
  box('jaw-Z', 'bearing', 61, mid.y, mid.z, 10, 7, 8, 'teal')
  box('sled', 'slide', 10, cy, 9.5, 26, 12, 9, 'teal')
  box('chuck', 'push', x, cy, 21.5, 9, 11, 14, 'gold')
  rod('push', 'push', q.ball, at(q.ball, Y, 44), 0.85)
  rod('nose', 'push', q.ball, q.ball, 1.6, 'gold')
  return parts
}
