// B09, Z up. A material node on each face, never a nearest-vertex lookup.
import { Vector3 } from 'three'
import { type Kami, kamiGauge } from '../physics/kami.ts'
import { d, path, pickup, type Stop } from './cycle.ts'
import { machine, type Part } from './machine.ts'

export const fixture = {
  datum: 36,
  lowerY: -32,
  lowerSeat: 24.5,
  length: 256,
  nose: 3.2,
  core: 2.65,
  padRadius: 3.35,
  reach: 120,
  sleeve: 10,
  shaft: 2,
  parkY: -78,
  first: 148,
  liftEnd: 162,
  stop: 384,
  samples: 224,
  uv: 18,
  cup: 8,
  compression: 0.55,
}
const f = fixture
export type Point = { y: number; z: number }
export type Contact = { k: number; upper: Point; back: Point; lower: Point; ny: number; nz: number }
const mix = (a: number, b: number, u: number) => a + (b - a) * u
export function contact(mesh: Kami, k: number): Contact {
  const state = mesh.at(k / mesh.count)
  const v = (f.uv / f.samples - 0.5) * 150 * Math.SQRT2
  const point = (y: number) => state.frame(new Vector3(0, y, 0))
  const top = point(v),
    { center, normal } = top
  const surface = (p: ReturnType<typeof point>, side = 1) => ({
    y: p.center.y + (side * p.normal.y * kamiGauge) / 2,
    z: f.datum + p.center.z + (side * p.normal.z * kamiGauge) / 2,
  })
  if (Math.abs(center.x) + Math.abs(normal.x) > 1e-7) throw Error('off-centre contact')
  return {
    k,
    upper: surface(top),
    back: surface(top, -1),
    lower: surface(point(-v)),
    ny: normal.y,
    nz: normal.z,
  }
}
export type Drive = Contact & { y: number; z: number; ballY: number; ballZ: number }
export function blend(a: Drive, b: Drive, u: number): Drive {
  const point = (p: Point, q: Point) => ({ y: mix(p.y, q.y, u), z: mix(p.z, q.z, u) })
  return {
    k: mix(a.k, b.k, u),
    upper: point(a.upper, b.upper),
    lower: point(a.lower, b.lower),
    back: point(a.back, b.back),
    ny: mix(a.ny, b.ny, u),
    nz: mix(a.nz, b.nz, u),
    y: mix(a.y, b.y, u),
    z: mix(a.z, b.z, u),
    ballY: mix(a.ballY, b.ballY, u),
    ballZ: mix(a.ballZ, b.ballZ, u),
  }
}
export const actions = [
  ['对准上层', '下吸座支撑底页，纸张两侧留空。'],
  ['建立吸附', '上吸盘落到纸面，保持同一个材料点。'],
  ['试提单层', '上吸盘随纸面倾斜，检查下层有没有跟着移动。'],
  ['送入托杆', '从开口正面伸入，球头先停在两层之间。'],
  ['托住纸角', '球头向上接触纸背，此时吸头仍在原位。'],
  ['吸头释放', '确认托杆承载，再释放上吸盘并垂直退让。'],
  ['翻过竖直位', '圆头沿纸背推进。压住下层的吸座保持不动。'],
  ['送向背面', '托杆越过中线，球头继续跟随同一处纸背。'],
  ['退出托杆', '先抬离纸面，再从正面抽回。后续仍需压平。'],
]
export function program(sheet: Kami) {
  if (sheet.open !== f.first || sheet.held !== f.stop) throw Error('incorrect petal sequence')
  function command(k: number): Drive {
    const p = contact(sheet, k)
    const h = f.cup - f.compression
    return {
      ...p,
      y: p.upper.y + p.ny * h,
      z: p.upper.z + p.nz * h - f.cup,
      ballY: p.back.y - p.ny * f.nose,
      ballZ: p.back.z - p.nz * f.nose,
    }
  }
  const p = command(f.first),
    hold = command(f.liftEnd)
  const park = { ballY: f.parkY, ballZ: 40 },
    up = { y: hold.y, z: d.park }
  const nodes: Drive[] = [
    { ...p, ...park, z: d.park },
    { ...p, ...park },
  ]
  const marks = [0, 1]
  for (let k = f.first + 1; k <= f.liftEnd; k++) nodes.push({ ...command(k), ...park })
  marks.push(nodes.length - 1)
  nodes.push({ ...hold, ballY: f.parkY, ballZ: hold.ballZ - 5 }, { ...hold, ballZ: hold.ballZ - 5 })
  marks.push(nodes.length - 1)
  nodes.push(hold)
  marks.push(nodes.length - 1)
  nodes.push({ ...hold, ...up })
  marks.push(nodes.length - 1)
  for (let k = f.liftEnd + 1; k <= f.stop; k++) {
    nodes.push({ ...command(k), ...up })
    if (k === 270) marks.push(nodes.length - 1)
  }
  const end = nodes[nodes.length - 1]
  marks.push(nodes.length - 1)
  nodes.push(
    { ...end, ballZ: end.ballZ + 20 },
    { ...end, ballZ: end.ballZ + 20, ballY: f.parkY },
    { ...end, ...park },
  )
  marks.push(nodes.length - 1)
  function at(t: number) {
    if (!Number.isFinite(t) || t < 0 || t >= nodes.length) throw RangeError('outside handoff')
    const i = Math.floor(t)
    return blend(nodes[i], nodes[Math.min(nodes.length - 1, i + 1)], t - i)
  }
  return { nodes, marks, at }
}
export type Program = ReturnType<typeof program>
export function dock(q: Drive): Stop {
  return { ...path[pickup], y: q.y, z: q.z }
}
export function cell(q: Drive) {
  const parts: Part[] = machine(dock(q),true) // Independent B bench retains its original frame.
  function add(
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    h: number,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    parts.push({
      id: 'handoff-' + id,
      group: 'handoff',
      center: [x, y, z],
      size: [w, l, h],
      paint,
      shape,
    })
  }
  const cy = q.ballY - f.length,
    Z = q.ballZ + d.deck
  if (cy - 16 < -359 || cy + 16 > -179 || Z - 12 < 36 || Z + 12 > 160)
    throw Error('front carriage overhang')
  add('extension', 0, -269.5, 8, 100, 189, 16, 'slate')
  add('track', -25, -269, 21, 20, 180, 10, 'steel')
  add('slide', -25, cy, 31, 30, 32, 10, 'teal')
  add('column', -25, cy, 98, 20, 26, 124, 'ivory')
  add('motor', -25, cy, 171, 22, 24, 22, 'charcoal')
  add('carriage', -12.5, cy, Z, 5, 24, 24, 'charcoal')
  add('clamp', 0, cy, Z, 20, 24, 24, 'orange')
  for (const j of [-1, 1])
    for (const i of [-1, 1])
      add('lock' + [i, j], 11.5, cy + 6 * i, Z + 8.6 * j, 3, 5.5, 5.5, 'steel', 'bolt')
  // The rod is socketed into the holder and has a smaller rigid core.
  add(
    'sleeve',
    0,
    (cy + 12 + q.ballY - f.reach) / 2,
    Z,
    f.sleeve,
    f.length - 12 - f.reach,
    f.sleeve,
    'charcoal',
    'wheel',
  )
  add('shaft', 0, q.ballY - (f.reach + f.nose) / 2, Z, 4, f.reach - f.nose, 4, 'steel', 'wheel')
  add('tip', 0, q.ballY, Z, 2 * f.nose, 2 * f.nose, 2 * f.nose, 'teal', 'ball')
  const z = d.deck
  add('foot', 0, f.lowerY, z + 2, 30, 28, 4, 'orange')
  add('post', 0, f.lowerY, z + (4 + f.lowerSeat) / 2, 12, 12, f.lowerSeat - 4, 'teal', 'round')
  add('lower', 0, f.lowerY, z + f.lowerSeat + 4, 8, 8, 8, 'dark', 'round')
  return parts
}

// Unit-load integration with s measured from the tip. Uniform gravity loads
// are accumulated separately on the solid tip and the thin-walled tube.
// Units are N, mm and N/mm². The tip load is a sensitivity case.
export function sag(load: number, slim = f.reach, E = 200000, density = 7.85e-6) {
  const len = f.length - 12,
    r = f.shaft,
    R = f.sleeve / 2
  if (!(slim > 0 && slim <= len && E > 0 && density > 0 && load >= 0))
    throw RangeError('beam inputs')
  const J = (Math.PI * r ** 4) / 4,
    K = (Math.PI * (R ** 4 - (R - 1) ** 4)) / 4
  const wt = density * 9.81 * Math.PI * r * r,
    ws = density * 9.81 * Math.PI * (R * R - (R - 1) ** 2)
  const tail = len - slim
  return {
    gravity:
      ((wt * slim ** 4) / (8 * J) +
        ((wt * (len ** 4 - slim ** 4)) / 8 + (ws - wt) * (tail ** 4 / 8 + (slim * tail ** 3) / 6)) /
          K) /
      E,
    tip: (load * (slim ** 3 / J + (len ** 3 - slim ** 3) / K)) / (3 * E),
  }
}

// A flexible lip tracks the same 48 material locations on the outer skin.
// Barycentric interpolation follows the alternating diagonal of grid(224).
export const sectors = 48
export function rim(p: Kami, k: number, upper: boolean) {
  const skin = p.at(k / p.count)
  const j = upper ? f.uv : f.samples - f.uv
  const uv = (i: number, j: number) =>
    skin.map(
      new Vector3(
        ((i - j) * 150) / (f.samples * Math.SQRT2),
        ((i + j - f.samples) * 150) / (f.samples * Math.SQRT2),
        kamiGauge / 2,
      ),
    )
  return Array.from({ length: sectors }, (_, i) => {
    const a = (2 * Math.PI * i) / sectors,
      s = (4 * f.samples) / (150 * Math.SQRT2)
    const u = j + s * (Math.cos(a) + Math.sin(a)),
      v = j + s * (Math.sin(a) - Math.cos(a))
    const x = Math.floor(u),
      y = Math.floor(v),
      du = u - x,
      dv = v - y
    const w = (x + y) % 2 === 1 ? Math.max(0, du + dv - 1) : Math.min(du, dv)
    const point = uv(x, y)
      .multiplyScalar(1 - du - dv + w)
      .addScaledVector(uv(x + 1, y), du - w)
      .addScaledVector(uv(x, y + 1), dv - w)
      .addScaledVector(uv(x + 1, y + 1), w)
    point.z += f.datum
    return point
  })
}
export function lips(p: Kami, q: Drive) {
  const top = contact(p, Math.min(q.k, f.liftEnd))
  const parked = q.z === d.park
  return {
    upper: parked
      ? Array.from({ length: sectors }, (_, i) => {
          const a = (2 * Math.PI * i) / sectors
          return new Vector3(4 * Math.cos(a), q.y + 4 * Math.sin(a), q.z)
        })
      : rim(p, top.k, true),
    lower: rim(p, q.k, false),
  }
}
// At the exchange a rectangular box around a tilted cup overlaps the tip
// box. Test the tapered wall strip by strip against the round tip instead.
export function bellows(q: Drive, points: Vector3[], upper: boolean) {
  const end = upper ? new Vector3(0, q.y, q.z + 8) : new Vector3(0, f.lowerY, f.lowerSeat)
  const r = upper ? 2.9 : 3.8
  return points.map((point, i) => {
    const a = ((upper ? 1 : -1) * i * 2 * Math.PI) / sectors
    const neck = end.clone().add(new Vector3(r * Math.cos(a), r * Math.sin(a), 0))
    return [point, point.clone().lerp(neck, 0.38), neck]
  })
}
export function cupMargin(a: Drive, b: Drive, ar: Vector3[], br: Vector3[]) {
  const walls = [bellows(a, ar, true), bellows(b, br, true)],
    tips = [a, b].map((q) => new Vector3(0, q.ballY, q.ballZ))
  let margin = Infinity
  for (let i = 0; i < sectors; i++) {
    const p = walls.flatMap((w, k) =>
      [...w[i], ...w[(i + 1) % sectors]].map((x) => x.clone().sub(tips[k])),
    )
    // Any fixed unit direction works if it separates both endpoint sets.
    const planes = [0, 6].map((k) =>
      p[k]
        .clone()
        .add(p[k + 3])
        .normalize(),
    )
    planes.push(new Vector3(0, 0, 1), new Vector3(0, 1, 0))
    const gap = Math.max(
      ...planes.map((axis) => Math.min(...p.map((v) => v.dot(axis))) - f.padRadius),
    )
    margin = Math.min(margin, gap)
  }
  return margin
}

// Checkpoints use illustrative playback time, never a motor clock.
export const beats = [0, 1.6, 4.1, 6.3, 7.6, 9.4, 14.8, 20.5, 23]
export const gates = [
  { at: 1, fault: '吸附未建立', hold: '保留下支撑，禁止试提。' },
  { at: 2, fault: '下层跟随', hold: '保持吸头位置，托杆不得进入。' },
  { at: 4, fault: '托杆未承载', hold: '禁止松开上吸盘。' },
  { at: 5, fault: '吸头未退清', hold: '停止托杆推进，保留下支撑。' },
  { at: 7, fault: '折边未固定', hold: '保留球头支撑，禁止抽杆。' },
]
export function checkpoint(t: number, delta: number, fault: number) {
  const end = beats[beats.length - 1]
  if (!Number.isFinite(t + delta) || t < 0 || t > end || delta < 0) throw RangeError('bad time')
  const stop = gates[fault] && beats[gates[fault].at]
  if (stop !== undefined && stop >= t && stop <= t + delta) return { time: stop, halt: true }
  return { time: Math.min(end, t + delta), halt: false }
}
export function cursor(plan: Program, t: number) {
  if (!(t >= 0 && t <= beats.at(-1)!)) throw RangeError('bad time')
  const step = beats.findIndex((v) => v >= t)
  const i = Math.max(0, step - 1)
  const a = plan.marks[i],
    b = plan.marks[i + 1],
    s = (t - beats[i]) / (beats[i + 1] - beats[i])
  // Split changes of direction into separate lift/feed/retract strokes.
  const ramp = (v: number) => v * v * (3 - 2 * v)
  const index =
    i === 2 || i === 5 || i === 6 || i === 7
      ? a + (b - a) * ramp(s)
      : a + Math.floor((b - a) * s) + ramp(((b - a) * s) % 1)
  return { step, index, pose: plan.at(index) }
}
