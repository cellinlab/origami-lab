// A04. Four compliant pick points on the two outside panels. The two
// YZ + roll stages are independent. Only the front one has an X carriage.
import { Vector3 as V } from 'three'
import d from './dimensions.json' with { type: 'json' }
import { kamiGauge } from '../physics/kami.ts'
import { collapseBytes, decodeSquare } from '../physics/square.ts'
import { timeOf } from '../physics/squareStart.ts'
import type { Block } from './leaf.ts'
import type { XYZ } from './machine.ts'
export const travel = {
  reach: 44,
  x: 10,
  y: 80,
  boot: 7,
  r: 2.8,
  park: 147,
  high: 108,
  home: 62,
  lift: 74,
  datum: 36,
  inc: 0.0125,
  spans: 125,
  lowerY: -32,
  lowerSeat: 24.5,
  receiverPark: 136,
  thickness: 4,
}
const f = travel,
  h = kamiGauge / 2,
  axis = new V(1, 0, 0),
  right = Math.PI / 2
export const gatherTimeline = [
  ['确认纸张回盘', '悬臂未复位'],
  ['升起两侧滑座', ''],
  ['翻转两排吸头', ''],
  ['移到四个取纸点', ''],
  ['落到纸面', ''],
  ['四路吸附建立', '吸头失压'],
  ['释放底台，抬离台面', ''],
  ['引导纸角下沉', ''],
  ['折线向内收拢', ''],
  ['两侧面立起', '侧角外翻'],
  ['合拢外层', ''],
  ['核对四角与开口', '纸角错层'],
  ['前排保持，后排泄压', '前排承载不足'],
  ['后排退出', ''],
  ['后排升至退让位', ''],
  ['后排翻回', ''],
  ['后排复位', '后排未退净'],
  ['前排带纸翻转', ''],
  ['校准开口方向', '纸层错位'],
  ['清空接纸区域', '下吸座未退净'],
  ['带纸移至 B 站', '托盘未到位'],
  ['下吸座伸入，纸张下降', '下吸座定位偏差'],
  ['下吸座接触并保持', '下吸座失压'],
  ['下吸座接手，前排抬起', ''],
  ['前排退到盘外', ''],
  ['翻回前排', ''],
  ['空载返回 A 站', ''],
  ['前排复位，下吸座持纸', '滑座未复位'],
  ['试台切换，空座退回', '退座未确认'],
] as const
export const gatherLabels = [
  ['取纸', 0],
  ['收角', 6],
  ['换手', 11],
  ['翻转', 16],
  ['送至 B', 19],
  ['接纸', 21],
  ['空返', 23],
] as const
export const dockAt = 22
export function decodeGather(bytes: ArrayBuffer) {
  const spline = decodeSquare(collapseBytes(bytes))
  if (spline.cells !== 112 || spline.count !== f.spans || spline.inc !== f.inc)
    throw Error('A04 trajectory')
  return spline
}
export type GatherSpline = ReturnType<typeof decodeGather>
export function phase(t: number, from: number, to = from + 1) {
  return Math.max(0, Math.min(1, (t - from) / (to - from)))
}
export function gatherAt(t: number, spline: GatherSpline) {
  if (!(t >= 0 && t <= gatherTimeline.length - 1)) throw RangeError('A04 time')
  const k = f.spans * phase(t, 6, 11),
    a = k * f.inc,
    tilt = f.spans * f.inc * phase(t, 16, 18)
  const chart = spline.at(timeOf(a))
  const x = d.pitch * (phase(t, 19) - 1),
    z =
      d.deck +
      h +
      5 * phase(t, 5) +
      (f.lift - 5 - h) * Math.sin(Math.min(right, a * 3.6)) -
      (f.lift - f.datum) * phase(t, 20.5, 21)
  const rx = -tilt
  const point = (u: number, v: number) => {
    const { center, normal } = chart.frame(new V(u, v, 0))
    return center
      .addScaledVector(normal, h)
      .applyAxisAngle(axis, a + rx)
      .add(new V(x, 0, z))
  }
  function side(s: number) {
    const rear = s === 1
    const tx = rear ? -d.pitch : x - d.pitch * phase(t, 25)
    const base = point(f.x, s * f.y)
    const first = rear ? 12 : dockAt
    const roll = -s * a + rx
    const normal = new V(0, -Math.sin(roll), Math.cos(roll))
    const pivot = base.clone().addScaledVector(normal, f.reach)
    if (t < 4) {
      pivot.y = s * (f.park + (f.y - f.park) * phase(t, 2))
      pivot.z =
        f.home +
        (f.high - f.home) * phase(t, 0) +
        (d.deck + kamiGauge + f.reach - f.high) * phase(t, 3)
    } else if (rear && t > first) {
      const contact = chart.frame(new V(f.x, s * f.y))
      const locked = contact.center.addScaledVector(contact.normal, h).applyAxisAngle(axis, a)
      const y0 = locked.y + f.reach * Math.sin(a)
      const z0 = d.deck + f.lift + locked.z + f.reach * Math.cos(a)
      pivot.y = y0 + (f.park - y0) * phase(t, 12)
      pivot.z = z0 + (f.high - z0) * phase(t, 13) + (f.home - f.high) * phase(t, 15)
    } else if (!rear && t > first) {
      pivot.z += 22 * phase(t, 22)
      pivot.y += (s * f.park - pivot.y) * phase(t, 23, 23.5)
      pivot.z += (f.high - pivot.z) * phase(t, 23.5, 24)
      pivot.z += (f.home - f.high) * phase(t, 26)
    }
    const swing = s * right
    const angle =
      t < 2
        ? swing * (1 - phase(t, 1))
        : rear
          ? -a + (swing + a) * phase(t, 14)
          : roll + swing * phase(t, 24)
    return { s, x: tx, y: pivot.y, z: pivot.z, angle, hold: t >= 5 && t <= first }
  }
  const receiver = {
    y: f.receiverPark + (f.lowerY - f.receiverPark) * (phase(t, 20, 20.5) - phase(t, 27)),
    hold: t >= 22 && t <= 27,
  }
  return { receiver, x, z, k, rx, t, chart, point, front: side(-1), rear: side(1) }
}
export type Gather = ReturnType<typeof gatherAt>
export function gatherRig(q: Gather) {
  const parts: Block[] = []
  function add(
    group: string,
    name: string,
    center: XYZ,
    size: XYZ,
    paint: string,
    roll = 0,
    shape: Block['shape'] = 'box',
  ) {
    parts.push({
      id: 'A04-' + group + '-' + name,
      group,
      center,
      size,
      paint,
      roll,
      spin: 0,
      shape,
    })
  }
  // The sliding arm stays above the 44 mm deck. Its post occupies
  // B09's surveyed centre. The compliant cup above it is drawn separately.
  const sy = q.receiver.y,
    top = 45 + f.thickness
  add('seat', 'cap', [0, 157, top + 2], [20, 18, 4], 'charcoal')
  add('seat', 'base', [0, 157, 30.5], [36, 18, 29], 'teal')
  for (const i of [-1, 1])
    add('seat', 'bearing' + i, [13 * i, 157, (45 + top + 4) / 2], [6, 18, top + 4 - 45], 'charcoal')
  add('tongue', 'slide', [0, sy + 96, (45 + top) / 2], [20, 220, f.thickness], 'steel')
  add(
    'tongue',
    'post',
    [0, sy, top + (d.deck + f.lowerSeat - top) / 2],
    [12, 12, d.deck + f.lowerSeat - top],
    'teal',
    0,
    'round',
  )
  add('track', 'X', [-54, -157, 22], [326, 16, 12], 'steel')
  add('track', 'rear', [-210, 157, 22], [26, 16, 12], 'steel')
  for (const arm of [q.front, q.rear]) {
    const { s, x, y, z, angle } = arm,
      r = s > 0 ? 16 : 0,
      g = s > 0 ? 'back' : 'front'
    add(g, 'carriage', [x + 86 - r, s * 157, 33], [24, 20, 10], 'teal')
    add(g, 'guide', [x + 86 - r, s * 157, 111], [12, 16, 146], 'ivory')
    add(g, 'slide', [x + 76 - r, s * 157, z], [8, 20, 18], 'charcoal')
    add(g, 'ram', [x + 68 - r, y + s * 89, z], [8, 178, 9], 'steel')
    add(g, 'drive', [x + 56 - r, y, z], [16, 16, 16], 'teal')
    add(g, 'spindle', [x + 35 - r / 2, y, z], [26 - r, 8, 8], 'steel', 0, 'bolt')
    add(g, 'bridge', [x + 3, y, z], [38, 8, 8], 'orange', angle)
    for (const i of [-1, 1]) {
      const w = (f.reach - 4 - f.boot) / 2 + 4
      add(
        g,
        'wand' + i,
        [x + i * f.x, y + w * Math.sin(angle), z - w * Math.cos(angle)],
        [4, 4, f.reach - 4 - f.boot],
        'steel',
        angle,
        'round',
      )
    }
  }
  return parts
}

// Uniform material-area integration of the final cubic chart. The
// integral of the four basis functions over one cell is [1,11,11,1]/24.
export function handover(q: Gather, mu = 0.3, grammage = 65) {
  if (q.t < 11 || q.t > 27 || !(mu > 0 && grammage > 0)) throw RangeError('handover')
  const w = new Float64Array(115)
  for (let i = 0; i < 112; i++)
    for (const [j, x] of [1, 11, 11, 1].entries()) w[i + j] += x / (24 * 112)
  let cy = 0,
    cz = 0
  for (let i = 0; i < 115; i++)
    for (let j = 0; j < 115; j++) {
      const k = (115 * i + j) * 3
      cy += w[i] * w[j] * q.chart.net[k + 1]
      cz += w[i] * w[j] * q.chart.net[k + 2]
    }
  const normal = q.front.angle,
    pad = q.point(f.x, -f.y),
    mass = grammage * 0.15 ** 2
  const weight = mass * 9.80665 // mN
  const along = weight * Math.cos(normal),
    shear = weight * Math.sin(normal)
  const arm = cy * Math.cos(q.rx) - cz * Math.sin(q.rx) - pad.y
  const moment = weight * arm
  // Two pads, assumed effective radius 2 mm. Necessary static bounds:
  // normal tension + remaining compression for friction and eccentricity.
  const radius = 2
  const need =
    (along + Math.max(Math.abs(shear) / mu, Math.abs(moment) / radius)) /
    (2 * Math.PI * radius ** 2)
  const lever = Math.hypot(arm, cy * Math.sin(q.rx) + cz * Math.cos(q.rx) + q.z - pad.z)
  const threshold = (weight * (1 + Math.max(1 / mu, lever / radius))) / (2 * Math.PI * radius ** 2)
  return { mass, moment, arm, need, threshold }
}

// Rectangular cantilever. Assume full restraint at the leading edge
// of the guide. A point load at the free end bounds a load at the cup.
export function receiverLoad(q: Gather, E = 200000, density = 7.85e-6, toolMass = 20) {
  if (!q.receiver.hold || !(E > 0 && density > 0 && toolMass >= 0)) throw Error('receiver load')
  const g = 9.80665,
    span = 148 - (q.receiver.y - 14),
    I = (20 * f.thickness ** 3) / 12
  const w = density * 20 * f.thickness * g
  const mass = 65 * 0.15 ** 2
  const sag = ((w * span ** 4) / 8 + ((((toolMass + mass) * g) / 1000) * span ** 3) / 3) / (E * I)
  // Weight sits above the seat. Available normal compression is
  // cup preload plus weight, with no credit for paper stiffness.
  const centre = handover(q).arm + q.point(f.x, -f.y).y
  const moment = mass * g * Math.abs(centre - q.receiver.y),
    r = 3
  return {
    sag,
    span,
    clearance: 1 - sag,
    moment,
    need: Math.max(0, moment / r - mass * g) / (Math.PI * r * r),
  }
}
