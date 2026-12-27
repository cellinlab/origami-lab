import model from './outputLoads.json' with { type: 'json' }
// C13. A removable contoured nest on a screw-driven slide. Dimensions
// are in the machine frame, in mm. The take frame stays at its front stop.
import type { Part, XYZ } from './machine.ts'
import { d, frame, last, type Stop } from './cycle.ts'
import { cradle, station, sequence, takeEnd } from './preform.ts'
import { clearance, commissioning, type Course } from './controller.ts'

export const slide = {
  inY: -cradle.stroke,
  outY: -510,
  lead: 8,
  top: 58,
  radius: 4.04,
  core: 3.9,
  passage: 6.4,
  spring: 1,
  heightError: 0.05,
}
export const supports = [
  { x: 9, y: -12, z: 116.42834127236934 },
  { x: 13, y: 44, z: 93.14546380033214 },
]
const { inY, outY } = slide
const lift = cradle.clearance
// [stage, missing signal, preview ms, slide Y, lift, gap, withdrawal]
// The two dwells on the supports allow transfer before finger opening.
export const output = [
  ['待检位保持', '', 0, outY, lift, 0, 0],
  ['确认空接料盘已锁定', '接料盘占用或缺失', 1500, outY, lift, 0, 0],
  ['空抽屉伸入夹架下方', '接料盘未到位', 6400, inY, lift, 0, 0],
  ['夹架降至离落座位 2 mm', '接近高度异常', 3700, inY, 2, 0, 0],
  ['低速接近四处软托', '接料高度异常', 2200, inY, slide.spring + 0.04, 0, 0],
  ['四点承重，确认夹指卸力', '支撑载荷不足', 2600, inY, 0, 0, 0],
  ['夹指上下张开', '取件夹指未张开', 3200, inY, 0, 1, 0],
  ['夹指向两侧退出纸边', '取件夹指未退出', 3600, inY, 0, 1, 1],
  ['空夹架升高，让出出料通道', '横梁未让行', 4000, inY, lift, 1, 1],
  ['载纸抽屉移出到取料位', '接料盘未送出', 6400, outY, lift, 1, 1],
  ['确认试件在盘且已离开夹架', '未确认试件离开夹架', 1800, outY, lift, 1, 1],
  ['空夹架降回取件初位', '取件夹架未复位', 3200, outY, 0, 1, 1],
] as const
export const delivered = output.length - 1
export const startOutput = clearance
export const endOutput = startOutput + delivered
export function outputAt(t: number) {
  if (!(t >= 0 && t <= delivered)) throw RangeError('C13 stroke')
  const a = output[Math.floor(t)],
    b = output[Math.ceil(t)],
    s = t % 1
  const u = s * s * s * (10 + s * (-15 + 6 * s))
  const mix = (i: 3 | 4 | 5 | 6) => a[i] + (b[i] - a[i]) * u
  const y = mix(3),
    rise = mix(4),
    gap = mix(5),
    out = mix(6)
  const paper: XYZ = [d.pitch, t < 5 ? inY : y, station.land + (t < 5 ? rise : 0)]
  const take = { ...sequence[takeEnd], takeZ: rise, takeOut: out, takeGap: gap, takeHold: t < 6 }
  const extension = slide.spring * (t <= 4 ? 1 : t >= 5 ? 0 : 1 - u)
  return { y, rise, gap, out, paper, take, extension, action: b[0] }
}
export function outputRig(y = outY, extension = slide.spring): Part[] {
  const parts: Part[] = []
  function add(id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') {
    center[0] += d.pitch
    parts.push({ id: 'out-' + id, group: 'output', center, size, shape, paint })
  }
  // The existing C12 apron ends at -399. The extension carries the drive.
  add('base', [0, -519, 8], [140, 240, 16], 'slate')
  for (const s of [-1, 1]) {
    add('rail' + s, [s * 40, -382, 23], [12, 394, 14], 'steel')
    for (const i of [-1, 1])
      add('runner' + s + 'x' + i, [s * 40, y + i * 31, 39], [18, 30, 18], 'teal')
  }
  add('screw', [0, -379, 32], [8, 362, 8], 'steel', 'wheel')
  add('end', [0, -192, 32], [22, 12, 32], 'teal')
  add('drive', [0, -576, 32], [32, 32, 32], 'charcoal')
  add('nut', [0, y, 35], [24, 26, 26], 'orange')
  add('plate', [0, y, 53], [106, 126, 10], 'ivory')
  for (const [i, p] of supports.entries())
    for (const s of [-1, 1]) {
      const key = i + 'x' + s
      const x = s * p.x,
        v = y + p.y
      const h = p.z - slide.top - 12
      add('socket' + key, [x, v, slide.top + h / 2], [10, 10, h], 'teal', 'round')
      add('pin' + key, [x, v, p.z - 7 + extension / 2], [5, 5, 10 + extension], 'steel', 'round')
      add('pad' + key, [x, v, p.z + extension], [8.08, 8.08, 8.08], 'orange', 'ball')
    }
  return parts
}
const tolerance = model.sensitivity.find((row) => row.height_mm === slide.heightError)
export const frictionRequired = tolerance?.mu ?? Infinity
export function withOutput(mu = 0.15): Course {
  if (!Number.isFinite(frictionRequired)) throw Error('C13 preflight')
  if (!Number.isFinite(mu) || mu < 0) throw RangeError('C13 friction')
  const pads = outputRig(inY, 0).filter((p) => p.shape === 'ball')
  if (
    Object.entries(slide).some(([k, v]) => model.slide[k as keyof typeof slide] !== v) ||
    pads.some((p, i) => p.center.some((v, j) => Math.abs(v - model.pads[i][j]) > 1e-8))
  )
    throw Error('C13 support data')

  const gates = commissioning.gates
  if (!gates.some((g) => g.at === clearance)) throw Error('no C12 interlock')
  return {
    gates: [
      ...gates.filter((g) => g.at <= clearance),
      ...output.slice(1).map(([signal, fault], i) => ({
        id: 'O-' + (i + 1),
        at: clearance + i + 1,
        signal,
        fault,
        ...(i === 4 ? { support: { mu, required: frictionRequired } } : {}),
      })),
      ...gates.filter((g) => g.at > clearance).map((g) => ({ ...g, at: g.at + delivered })),
    ],
    times: [
      ...commissioning.times.slice(0, clearance),
      ...output.slice(1).map((row) => row[2]),
      ...commissioning.times.slice(clearance),
    ],
  }
}
export function outputFrame(t: number): Stop {
  if (!Number.isFinite(t) || t < 0 || t > last + delivered) throw RangeError('C13 timeline')
  if (t < clearance) return frame(t)
  const release = Math.min(t - clearance, delivered)
  const base = frame(t - release)
  return { ...base, release, action: t <= endOutput ? outputAt(release).action : base.action }
}
