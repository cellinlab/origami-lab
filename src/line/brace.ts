// B09-H. Two centre slides inside the existing double roller fork.
// Coordinates refer to the actual wheel axes in machine mm.
import { forkRig, nipAt, punch } from './nip.ts'
import type { Part, XYZ } from './machine.ts'

export const pinch = {
  y: -29.9250537,
  lo: 116.00364778,
  hi: 119.03623491,
  preload: 0.02,
  radius: 1.5,
  lift: 9,
  parked: -60,
  stop: -65,
}
const offset = pinch.lift - punch.offset
// height(y) of the lower wheel is ABOVE the beam by 7.5 mm.
// The ball is above that same beam by 9 mm.
const seatLo = pinch.lo - offset,
  seatHi = pinch.hi + offset
const back = nipAt(0)
const reach = pinch.y - pinch.stop
const open = [102.5, 138] as const
export const braceMoves = [
  [back.y, back.lo, back.hi, pinch.parked, '压叉停放', '', 0],
  [back.y, ...open, pinch.parked, '压叉降到入口，确认中线夹缩回', '中线夹未缩回', 3200],
  [pinch.stop, ...open, pinch.parked, '滚轮停在纸边外', '滚轮越位', 3800],
  [pinch.stop, ...open, reach, '两指从纸张上下伸到中线', '中线夹未对正', 5400],
  [pinch.stop, seatLo - pinch.preload, open[1], reach, '下指刚好接触纸背', '托底位置异常', 2800],
  [
    pinch.stop,
    seatLo - pinch.preload,
    seatHi + pinch.preload,
    reach,
    '上指贴面，确认夹住单层',
    '夹层数量异常',
    3000,
  ],
  [pinch.stop, seatLo, seatHi, reach, '两指各预压 20 μm，核对防滑余量', '中线夹持失效', 2500],
] as const
export const seated = braceMoves.length - 1
export const releaseMoves = [
  ['两侧吸头保持，中线夹同步减载', '中线夹卸载异常'],
  ['上指抬升，复测纸形', '离开上指后纸形异常'],
  ['下指放低，确认夹指接手', '原夹指未接稳'],
  ['中线夹缩回导套', '缩回行程不足'],
  ['压叉平移至纸外', '压叉退让不足'],
  ['压叉归位，复核翻面空间', '压叉未归位'],
] as const
export const braceEnd = seated + releaseMoves.length
export function braceStep(i: number) {
  if (!Number.isInteger(i) || i < 0 || i > braceEnd) throw RangeError('brace travel')
  const j = i <= seated ? i : braceEnd - i
  const [y, lo, hi, slide] = braceMoves[j]
  const [signal, fault] =
    i <= seated ? [braceMoves[i][4], braceMoves[i][5]] : releaseMoves[i - seated - 1]
  return { y, lo, hi, slide, signal, fault, ms: braceMoves[i <= seated ? i : j + 1][6] }
}
export function braceAt(t: number) {
  if (!(t >= 0 && t <= braceEnd)) throw RangeError('brace stroke')
  // Use the same numerical interpolation direction on the way out.
  const u = t > seated ? braceEnd - t : t
  const a = braceStep(Math.floor(u)),
    b = braceStep(Math.ceil(u))
  const mix = (key: 'y' | 'lo' | 'hi' | 'slide') => a[key] + (b[key] - a[key]) * (u % 1)
  const slide = mix('slide'),
    y = mix('y'),
    lo = mix('lo'),
    hi = mix('hi')
  return {
    y,
    lo,
    hi,
    slide,
    signal: braceStep(Math.ceil(t)).signal,
    lower: lo + offset,
    upper: hi - offset,
    tipY: y + slide,
  }
}

export function cage(pressStroke = 0, stroke = 0) {
  const pose = stroke ? braceAt(stroke) : { ...nipAt(pressStroke), slide: pinch.parked }
  const { lo, hi, y, slide } = pose
  const parts: Part[] = []
  const add = (id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') =>
    parts.push({ id: 'brace-' + id, group: 'brace', center, size, paint, shape })
  for (const i of [0, 1]) {
    const s = i ? 1 : -1
    const z = (i ? hi : lo) + s * punch.offset
    const cy = y + slide,
      ball = z - s * pinch.lift
    // The slider's buried portion stays inside the sleeve. Use the
    // exposed length for the mutable box instead of omitting this pair.
    const mouth = y - 66,
      overlap = mouth - (cy - 133)
    if (overlap < 31 || overlap > 128) throw Error('insufficient engagement')
    add('guide' + i, [0, y - 135, z], [8, 138, 8], 'slate')
    add('slide' + i, [0, (mouth + cy + 3) / 2, z], [4, cy + 3 - mouth, 5], 'steel')
    const length = pinch.lift - 1 - 2.5
    add('post' + i, [0, cy, z - s * (2.5 + length / 2)], [2, 2, length], 'steel', 'round')
    add('ball' + i, [0, cy, ball], [3, 3, 3], i ? 'orange' : 'teal', 'ball')
  }
  return { frame: forkRig(pose), parts }
}
