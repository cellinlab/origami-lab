// B09-P. A front slide carries two independently driven Z beams. The
// existing support rod passes under the parked beams. All units in mm.
import contact from './nip.json' with { type: 'json' }
import type { Part, XYZ } from './machine.ts'

export const punch = { x: 8.5, y: -10.15, r: 2.5, core: 2.4, park: -195, span: 210, offset: 7.5 }
export const dock = 219,
  touch = dock + 4,
  pressed = touch + contact.length - 1,
  clear = pressed + 4
const gap = [102.5, 138]
type Position = { k: number; y: number; lo: number; hi: number }
export const gates = [
  [dock, '四对夹点稳定', '夹点未稳'],
  [dock + 1, '压叉已张开', '入口高度错误'],
  [dock + 2, '压叉进入纸张两侧', '压叉未对准'],
  [dock + 3, '下叉先托住底层', '底托未承载'],
  [touch, '上叉轻压，确认接触', '压头未贴合'],
  [pressed, '四点压合到位', '压合超限'],
  [pressed + 1, '松开上叉，确认纸形保持', '上叉卸载回弹'],
  [pressed + 2, '放低底托，检查夹持', '底托撤离滑移'],
  [pressed + 3, '压叉退出纸外', '压叉未退清'],
  [clear, '压叉抬至停放位', '压叉未归位'],
] as const
function node(t: number): Position {
  const k = Math.min(t, dock) + Math.min(contact.length - 1, Math.max(0, t - touch))
  const inside = t >= dock + 2 && t <= pressed + 2
  if (t <= dock || t === clear) return { k, y: punch.park, lo: 184, hi: 210 }
  const [bottom, top] = contact[k - dock]
  return {
    k,
    y: inside ? punch.y : punch.park,
    lo: t >= touch - 1 && t <= pressed + 1 ? bottom : gap[0],
    hi: t >= touch && t <= pressed ? top : gap[1],
  }
}
export function nipAt(t: number) {
  if (!(t >= 0 && t <= clear)) throw RangeError('B09-P travel')
  const a = node(Math.floor(t)),
    b = node(Math.ceil(t)),
    u = t % 1
  const mix = (x: number, y: number) => x + (y - x) * u
  return { k: mix(a.k, b.k), lo: mix(a.lo, b.lo), hi: mix(a.hi, b.hi), y: mix(a.y, b.y) }
}
export function nipFrame(t: number) {
  const q = nipAt(t)
  const step = gates.find(([s]) => s === Math.ceil(t))
  const action =
    t <= dock
      ? '四对夹指保持 · 对称收边'
      : t > touch && t <= pressed
        ? '上下压叉与四对夹指同步收拢'
        : step![1]
  return { closing: q.k, pressStroke: t, action }
}
export function nipDuration(i: number) {
  if (i === dock + 2 || i === pressed + 3) return 7400
  return i <= dock ? 100 : i > touch && i <= pressed ? 162 : 3700
}

export function nipRig(t = 0) {
  const { lo, hi, y } = nipAt(t),
    cy = y - punch.span
  const parts: Part[] = []
  function add(id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') {
    parts.push({ id: 'nip-' + id, group: 'nip', center, size, paint, shape })
  }
  add('base', [81, -320.5, 8], [62, 291, 16], 'slate')
  add('rail', [87, -316, 22], [20, 248, 12], 'steel')
  add('truck', [87, cy, 33], [26, 32, 10], 'teal')
  add('upright', [87, cy, 135], [16, 24, 194], 'ivory')
  for (const [j, h] of [lo, hi].entries()) {
    const s = j ? 1 : -1,
      z = h + s * punch.offset
    add('slide' + j, [72, cy, z], [14, 20, 16], 'teal')
    add('cross' + j, [26, cy, z], [78, 12, 8], 'orange')
    for (const i of [-1, 1]) {
      const tag = j + 'x' + i,
        x = i * punch.x
      add('bar' + tag, [x, y - 100, z], [5, 208, 8], 'steel')
      add('stem' + tag, [x, y, h + s * 1.75], [2.2, 2.2, 3.5], 'charcoal', 'round')
      add('ball' + tag, [x, y, h], [5, 5, 5], 'orange', 'ball')
    }
  }
  return parts
}
