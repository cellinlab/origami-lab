import input from './preform.json' with { type: 'json' }
import d from './dimensions.json' with { type: 'json' }
import type { Part, XYZ } from './machine.ts'

// B07 / B08. Machine mm, global Z. The upper head is the existing
// B09 slide. Its rigid stem ends 8 mm above the nominal tool origin.
export const rest = { sx: 40, sy: 92, sz: 138, py: 181, pz: 62.5, y: 0, z: d.park + d.deck }
const patch = (i: number) => {
  const [sx, sy, sz, y, z, pz] = input.drive[i]
  return { sx, sy, sz, y, z, pz, py: 35.3 }
}
const side = patch(0),
  tip = patch(75)
type Pose = typeof rest & { k: number; sides: boolean; top: boolean; prop: boolean; tip: boolean }
export type Form = Pose & { action: string; gate: string; step: number }
export const sequence: Form[] = [],
  phases: { label: string; at: number }[] = []
let q: Pose = { ...rest, k: 0, sides: false, top: false, prop: false, tip: false }
let step = 7
function emit(action: string, change: Partial<Pose> = {}, gate = '') {
  q = { ...q, ...change }
  sequence.push({ ...q, action, gate, step })
}
const mark = (label: string) => phases.push({ label, at: sequence.length - 1 })
emit('复核下吸座保持', {}, '底层失压')
mark('接纸')
emit('纸拱下方送入托臂', { py: side.py })
emit('两侧吸头和上吸头移到位', { sx: side.sx, sy: side.sy, y: side.y })
emit('上吸头与下托臂贴合', { z: side.z, pz: side.pz })
emit('固定顶部两面', { top: true, prop: true }, '顶部接触不稳')
emit('两侧吸头落到正面', { sz: side.sz })
emit('两侧独立建立吸附', { sides: true }, '一侧未吸住')
mark('两侧吸附')
for (let k = 1; k <= 148; k++) {
  const j = Math.min(k, 148 - k)
  step = k <= 34 ? 7 : 8
  emit(
    k <= 34
      ? '只收正面两侧'
      : k <= 74
        ? '上吸下托，弯起顶角'
        : k <= 114
          ? '放回顶角'
          : '左右斜边复展',
    { k, ...patch(j) },
    (
      { 34: '背页被带起', 74: '顶角超程', 114: '顶部未复位', 148: '开口方向不符' } as Record<
        number,
        string
      >
    )[k],
  )
  if (k === 34) mark('侧折止点')
  if (k === 74) mark('顶折止点')
}
emit('放开两侧和顶部，下吸座保持', { top: false, sides: false, prop: false }, '底层未保持')
emit('上方吸头升起，下托臂下降', { z: rest.z, sz: rest.sz, pz: rest.pz })
emit('两侧退到纸外', { sy: rest.sy, sx: rest.sx })
emit('托臂退回，复核纸层', { py: rest.py }, '托臂未退净')
step = 9
mark('复展到位')
emit('上吸头移到开口端', { y: tip.y })
emit('接触正面最上层', { z: tip.z })
emit('上下吸附分路保持', { tip: true }, '上层失压')
for (let k = 149; k <= 162; k++) {
  const { y, z } = patch(k - 148 + 75)
  emit('试提正面单层', { k, y, z }, k === 162 ? '下层跟起' : '')
}
export const liftAt = sequence.length - 1
mark('试提终点')
for (let k = 161; k >= 148; k--) {
  const { y, z } = patch(k - 148 + 75)
  emit('按原路放回试提角', { k, y, z })
}
emit('上吸头泄压', { tip: false }, '上吸头未释放')
emit('上吸头抬离', { z: rest.z })
emit('试折完成，保留下吸座', { y: 0 }, '支撑不稳')
mark('回位')
export const formLast = sequence.length - 1
export function formAt(t: number): Form {
  if (!(t >= 0 && t <= formLast)) throw RangeError('preform time')
  const a = sequence[Math.floor(t)],
    b = sequence[Math.ceil(t)]
  const out = { ...b }
  for (const key of ['sx', 'sy', 'sz', 'py', 'pz', 'y', 'z', 'k'] as const)
    out[key] = a[key] + (b[key] - a[key]) * (t % 1)
  return out
}
export function formRig(q: Form) {
  const parts: Part[] = []
  function add(
    g: string,
    n: string,
    center: XYZ,
    size: XYZ,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    parts.push({ id: 'B07-' + g + '-' + n, group: g, size, center, paint, shape })
  }
  add('support', 'extension', [0, 212, 8], [88, 74, 16], 'slate')
  for (const sign of [-1, 1]) {
    const g = sign > 0 ? 'R' : 'L',
      z = q.sz + 26
    add(g, 'foot', [sign * 70, 154, 21], [24, 26, 10], 'teal')
    add(g, 'post', [sign * 74, 154, 108], [12, 18, 164], 'ivory')
    add(g, 'bearing', [sign * 63, 154, z], [10, 22, 20], 'charcoal')
    add(g, 'arm', [sign * 52, q.sy + 104, z], [12, 200, 8], 'steel')
    add(g, 'rail', [sign * 41, q.sy, z], [34, 8, 8], 'teal')
    add(g, 'block', [sign * q.sx, q.sy, z - 8], [10, 8, 8], 'orange')
    add(g, 'tube', [sign * q.sx, q.sy, q.sz + 10], [3, 3, 8], 'steel', 'round')
    add('jack', 'post' + g, [sign * 19, 218, 50], [12, 26, 68], 'ivory')
    add('jack', 'shoe' + g, [sign * 9.5, 218, q.pz - 5], [7, 22, 10], 'teal')
  }
  add('jack', 'rod', [0, q.py + 104, q.pz - 5], [12, 220, 4], 'steel')
  return parts
}
