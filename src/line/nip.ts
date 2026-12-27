// B09-P. A front slide carries two independently driven Z beams. The
// existing support rod passes under the parked beams. All units in mm.
import contact from './nip.json' with { type: 'json' }
import rollingLoad from './rollingLoad.json' with { type: 'json' }
import rolling from './rolling.json' with { type: 'json' }
import response from './deflection.json' with { type: 'json' }
import type { Part, XYZ } from './machine.ts'

export const punch = { x: 8.5, y: -10.15, r: 2.5, core: 2.4, park: -195, span: 210, offset: 7.5 }
export const dock = 219,
  touch = dock + 4,
  pressed = touch + contact.length - 1,
  peak = pressed + response.spans,
  released = peak + response.spans,
  clear = released + 4

// The jaw marks stay fixed while the tips move. Only this short excursion
// has a solved elastic response. Reuse each exact knot on the return.
export function probeAt(t: number) {
  const level = Math.max(0, response.spans - Math.abs(t - peak))
  const a = response.levels[Math.floor(level)]
  const b = response.levels[Math.ceil(level)]
  const lerp = (x: number, y: number) => x + (level % 1) * (y - x)
  return {
    level,
    um: lerp(a.um, b.um),
    upper: lerp(a.upper, b.upper),
    lower: lerp(a.lower, b.lower),
  }
}
const gap = [102.5, 138]
type Position = { k: number; y: number; lo: number; hi: number }
export const gates = [
  [dock, '四对夹点稳定', '夹点未稳'],
  [dock + 1, '压叉已张开', '入口高度错误'],
  [dock + 2, '压叉进入纸张两侧', '压叉未对准'],
  [dock + 3, '下叉先托住底层', '底托未承载'],
  [touch, '上轮轻压，确认滚压起点', '压头未贴合'],
  [touch + 41, '核对上下滚轮转向', '滚轮未随动'],
  [touch + 82, '检查滚轮中段角位移', '滚轮中途卡滞'],
  [touch + 123, '轮架位置与夹持同步', '左右滚轮不同步'],
  [touch + 145, '核对双侧轮压与夹持', '滚压力偏差'],
  [pressed, '四点压合到位', '压合超限'],
  [pressed + 1, '确认 10 μm 的压头载荷', '首段刚度异常'],
  [pressed + 2, '确认 20 μm 的压头载荷', '底层失去支撑'],
  [pressed + 3, '确认 30 μm 的压头载荷', '载荷上升过快'],
  [peak, '上叉停止，核对载荷峰值', '峰值载荷超限'],
  [released, '恢复到初始预压，核对回弹', '纸面未回到预压位置'],
  [released + 1, '松开上叉，确认纸形保持', '上叉卸载回弹'],
  [released + 2, '放低底托，检查夹持', '底托撤离滑移'],
  [released + 3, '压叉退出纸外', '压叉未退清'],
  [clear, '压叉抬至停放位', '压叉未归位'],
] as const
function node(t: number): Position {
  const k = Math.min(t, dock) + Math.min(contact.length - 1, Math.max(0, t - touch))
  const inside = t >= dock + 2 && t <= released + 2
  if (t <= dock || t === clear) return { k, y: punch.park, lo: 184, hi: 210 }
  const [bottom, top, feed] = contact[k - dock]
  const probe = probeAt(t)
  return {
    k: k + probe.level,
    y: inside ? feed : punch.park,
    lo: t >= touch - 1 && t <= released + 1 ? bottom : gap[0],
    hi: t >= touch && t <= released ? top - probe.um / 1000 : gap[1],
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
// Passive wheel angles follow the local paper velocity. Lateral slip
// remains in the fit. The air column moves with the rollers and is
// distinct from the four fixed gauges used by the final stop.
export function rollAt(t: number) {
  const k = Math.min(pressed, Math.max(t, touch)) - touch
  const value = (i: number) => {
    const a = rolling[Math.floor(k)][i]
    return a + (k % 1) * (rolling[Math.ceil(k)][i] - a)
  }
  const load = (i: number) => {
    const a = rollingLoad.rows[Math.floor(k)][i]
    return a + (k % 1) * (rollingLoad.rows[Math.ceil(k)][i] - a)
  }
  const feed = nipAt(k + touch).y - contact[0][2]
  return {
    feed,
    air: value(0),
    upperForce: load(1),
    lowerForce: load(0),
    upperTravel: load(3),
    lowerTravel: load(2),
    reduction: (load(4) - load(5)) * 1000,
    lower: value(1),
    upper: value(2),
    lowerSlip: value(3),
    upperSlip: value(4),
  }
}

export function nipFrame(t: number) {
  const q = nipAt(t)
  const step = gates.find(([s]) => s === Math.ceil(t))
  const action =
    t <= dock
      ? '四对夹指保持 · 对称收边'
      : t > touch && t <= pressed
        ? '上下滚轮随夹指向纸拱推进'
        : t > pressed && t <= peak
          ? '锁定下叉 · 上叉分级加压'
          : t > peak && t <= released
            ? '减载 · 测量纸面回弹'
            : step![1]
  return { closing: q.k, pressStroke: t, action }
}
export function nipDuration(i: number) {
  if (i > pressed && i <= released) return 5600
  if (i === dock + 2 || i === released + 3) return 7400
  return i <= dock ? 100 : i > touch && i <= pressed ? 162 : 3700
}

export function nipRig(t = 0) {
  return forkRig(nipAt(t))
}
export function forkRig({ lo, hi, y }: Pick<Position, 'lo' | 'hi' | 'y'>) {
  const cy = y - punch.span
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
      for (const dx of [-1, 1])
        add('ear' + dx + '-' + tag, [x + dx * 2.2, y, h + s * 1.4], [0.6, 1.5, 4.2], 'steel')
      add('pin' + tag, [x, y, h], [5, 0.8, 0.8], 'charcoal', 'bolt')
      add('roller' + tag, [x, y, h], [3.79, 5, 5], 'orange', 'ball')
    }
  }
  return parts
}
