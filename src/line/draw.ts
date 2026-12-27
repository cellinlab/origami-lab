// B09-D. Two X carriages with vertical hollow stems. A common Y crosshead
// runs under the rear bridge. The shaft stays locked at Z=120 throughout.
import type { Part, XYZ } from './machine.ts'
import { Vector3 } from 'three'
import type { FormSheet } from './preformSheet.ts'
import { strokes, firstDraw, lastDraw, changeSide, lastSide } from './closing.ts'

export const cup = {
  radius: 1.5,
  hard: 1.35,
  preload: 0.04,
  site: 4 * 225 + 112,
  homeY: 93,
  homeZ: 194,
  shaft: 120,
}
export const dockDraw = 4
export const parkedDraw: XYZ = [15, cup.homeY, cup.homeZ]
export function drawPoint(v: Float64Array) {
  const p = new Vector3().fromArray(v, 3 * cup.site)
  const n = p
    .clone()
    .sub(new Vector3().fromArray(v, 3 * (225 ** 2 + cup.site)))
    .normalize()
  if (!(n.z >= Math.cos((65 * Math.PI) / 180))) throw Error('B09-D angle')
  p.addScaledVector(n, cup.radius - cup.preload)
  return [p.x, p.y, p.z + cup.shaft] as XYZ
}
export function drawCenter(sheet: FormSheet, t: number): XYZ {
  if (!(t >= 0 && t <= drawEnd)) throw RangeError('B09-D stroke')
  if (t === 0) return parkedDraw
  const node = (i: number): XYZ => {
    if (!i) return parkedDraw
    const [x, y, z] = drawPoint(
      sheet.skin(sheet.last + (i <= dockDraw ? strokes : firstDraw + i - dockDraw)),
    )
    return [x, y, i === 1 ? cup.homeZ : i === 2 ? z + 5 : z]
  }
  const a = node(Math.floor(t)),
    b = node(Math.ceil(t))
  return a.map((v, i) => v + (b[i] - v) * (t % 1)) as XYZ
}
export function drawRig([x, y, z]: XYZ = parkedDraw, left: XYZ = [-x, y, z]): Part[] {
  if (left[1] !== y) throw Error('one Y beam')
  const out: Part[] = []
  const add = (id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') =>
    out.push({ id: 'draw-' + id, group: 'draw', center, size, shape, paint })
  add('cross', [0, y + 10, 237], [250, 10, 10], 'teal')
  for (const s of [-1, 1]) {
    add('bracket' + s, [s * 117.5, 124, 253], [8, 14, 10], 'teal')
    add('rail' + s, [s * 117.5, 58, 253], [10, 118, 10], 'steel')
    add('truck' + s, [s * 117.5, y + 10, 245], [14, 20, 6], 'slate')
    const [cx, , cz] = s < 0 ? left : [x, y, z]
    add('guide' + s, [cx, y, 237], [9, 10, 14], 'orange')
    add('stem' + s, [cx, y, cz + 58], [2, 2, 114], 'steel', 'round')
    add('tip' + s, [cx, y, cz], [3, 3, 3], 'teal', 'ball')
  }
  return out
}

export const drawEnd = dockDraw + lastDraw - firstDraw
export const drawGates = [
  [1, '横梁对准两侧纸边', '横梁未对准'],
  [2, '两吸头下降到纸面上方', '探头高度异常'],
  [3, '软球头贴住材料标记', '软球头未贴合'],
  [dockDraw, '左右负压建立，四对夹指保持', '牵引吸头失压'],
  [dockDraw + 10, '检查两侧同步', '两侧行程偏差'],
  [dockDraw + 20, '确认原夹点跟随', '夹指跟随超差'],
  [drawEnd, '停止牵引并保持吸附', '牵引保持失效'],
] as const
export function drawFrame(t: number) {
  if (!(t >= 0 && t <= drawEnd)) throw RangeError('B09-D stroke')
  const action = drawGates.find(([i]) => i === Math.ceil(t))?.[1] ?? '双吸头沿纸边向内牵引'
  return { drawStroke: t, closing: firstDraw + Math.max(0, t - dockDraw), action }
}

export const sideSwitch = drawEnd + changeSide - lastDraw,
  sideEnd = drawEnd + lastSide - lastDraw
export const sideGates = [
  [drawEnd + 1, '左吸头保持，确认右侧可进给', '左侧保持失效'],
  [sideSwitch + 2, '右侧停稳，确认左侧可进给', '右侧保持失效'],
  [sideEnd + 2, '两侧停止，复测八处纸层', '分侧保持失效'],
] as const
// Y is mechanically shared. Keep it at the last simultaneous command.
// Choose X,Z on the sphere at the specified preload, nearest the normal.
export function sideHeads(sheet: FormSheet, t: number): [XYZ, XYZ] {
  if (!(t >= drawEnd && t <= sideEnd)) throw RangeError('side stroke')
  const [x, y, z] = drawCenter(sheet, drawEnd)
  function at(i: number, side: 1 | -1): XYZ {
    if (i === drawEnd) return [side * x, y, z]
    const v = sheet.skin(sheet.last + lastDraw + i - drawEnd)
    const j = side === 1 ? cup.site : 112 * 225 + 4
    const p = new Vector3().fromArray(v, 3 * j)
    const normal = p
      .clone()
      .sub(new Vector3().fromArray(v, 3 * (j + 225 ** 2)))
      .normalize()
    const r = cup.radius - cup.preload
    const scale = Math.sqrt(r * r - (y - p.y) ** 2) / Math.hypot(normal.x, normal.z)
    const limit = Math.cos((65 * Math.PI) / 180)
    if (!(normal.z >= limit && normal.z * scale >= limit * r)) throw Error('side head tilt')
    return [p.x + normal.x * scale, y, p.z + normal.z * scale + cup.shaft]
  }
  function tip(side: 1 | -1): XYZ {
    const a = at(Math.floor(t), side),
      b = at(Math.ceil(t), side)
    return a.map((v, j) => v + (b[j] - v) * (t % 1)) as XYZ
  }
  return [tip(1), tip(-1)]
}
export function sideFrame(t: number) {
  if (!(t >= drawEnd && t <= sideEnd + 2)) throw RangeError('alternate stroke')
  // Hold for one extra feedback node before either independent motion.
  const stroke = t <= sideSwitch + 1 ? Math.max(drawEnd, t - 1) : Math.max(sideSwitch, t - 2)
  return {
    drawStroke: stroke,
    closing: lastDraw + stroke - drawEnd,
    action:
      sideGates.find(([k]) => k === Math.ceil(t))?.[1] ??
      (stroke <= sideSwitch ? '右侧收折，左侧保持' : '左侧收折，右侧保持'),
  }
}

// The hollow stems are circular. Turn about Z so that the material mark
// stays at the same azimuth on its ball. Polar motion remains uncompensated.
export function headYaw(sheet: FormSheet, t: number): [number, number] {
  if (!(t >= 0 && t <= sideEnd)) throw RangeError('head rotation')
  if (t <= drawEnd) return [0, 0]
  function at(i: number) {
    const v = sheet.skin(sheet.last + lastDraw + i - drawEnd)
    return sideHeads(sheet, i).map(([x, y], k) => {
      const j = 3 * (k ? 112 * 225 + 4 : cup.site)
      return new Vector3(x - v[j], y - v[j + 1], 0)
    })
  }
  const initial = at(drawEnd)
  const a = at(Math.floor(t)),
    b = at(Math.ceil(t))
  return initial.map((p, i) => {
    const r = a[i].lerp(b[i], t % 1)
    if (p.dot(r) <= 0) throw Error('lost marked meridian')
    const yaw = Math.atan2(p.x * r.y - p.y * r.x, p.dot(r))
    return Math.abs(yaw) < 1e-12 ? 0 : yaw
  }) as [number, number]
}
