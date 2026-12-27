// B09-D. Two X carriages with vertical hollow stems. A common Y crosshead
// runs under the rear bridge. The shaft stays locked at Z=120 throughout.
import type { Part, XYZ } from './machine.ts'
import { Vector3 } from 'three'
import type { FormSheet } from './preformSheet.ts'
import { strokes, firstDraw, lastDraw } from './closing.ts'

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
export function drawRig([x, y, z]: XYZ = parkedDraw): Part[] {
  const out: Part[] = []
  const add = (id: string, center: XYZ, size: XYZ, paint: string, shape: Part['shape'] = 'box') =>
    out.push({ id: 'draw-' + id, group: 'draw', center, size, shape, paint })
  add('cross', [0, y + 10, 237], [250, 10, 10], 'teal')
  for (const s of [-1, 1]) {
    add('bracket' + s, [s * 117.5, 124, 253], [8, 14, 10], 'teal')
    add('rail' + s, [s * 117.5, 58, 253], [10, 118, 10], 'steel')
    add('truck' + s, [s * 117.5, y + 10, 245], [14, 20, 6], 'slate')
    add('guide' + s, [s * x, y, 237], [9, 10, 14], 'orange')
    add('stem' + s, [s * x, y, z + 58], [2, 2, 114], 'steel', 'round')
    add('tip' + s, [s * x, y, z], [3, 3, 3], 'teal', 'ball')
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
