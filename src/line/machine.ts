// Shared bill of volumes for the browser, swept box test and STEP layout.
import { d, head, type Stop } from './cycle.ts'
import { stylus as tool } from './score.ts'
export type XYZ = [number, number, number]
export type Part = {
  id: string
  group: string
  size: XYZ
  center: XYZ
  paint: string
  shape: 'box' | 'round' | 'wheel' | 'plate' | 'ball' | 'bolt' | 'stylus'
}
export function machine(q: Stop, legacyBench = false) {
  const parts: Part[] = []
  let group = 'bed'
  function part(
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    h: number,
    paint = 'ivory',
    shape: Part['shape'] = 'box',
  ) {
    parts.push({ id: group + '-' + id, group, center: [x, y, z], size: [w, l, h], paint, shape })
  }
  part('plinth', 0, 0, 8, d.bed[0], d.bed[1], d.bed[2], 'slate')
  for (const j of [-1, 1]) {
    part('rail' + j, 0, j * d.rail, 21, 820, 14, 10, 'steel')
    part('slot' + j, 0, j * 172, 17, 840, 4, 2, 'dark')
    for (const x of [-383, 383]) part('foot' + [j, x], x, j * 148, -5, 50, 34, 10, 'dark')
  }
  part('drive', 0, 0, 22, 794, 18, 12, 'dark')
  part('motor', -412, 0, 24, 30, 36, 16, 'teal')
  group = 'tray'
  const tx = q.tray
  for (const j of [-1, 1])
    for (const i of [-1, 1]) part('runner' + [j, i], tx + i * 75, j * d.rail, 30, 40, 22, 8, 'teal')
  part('link', tx, 0, 31, 42, 22, 6, 'steel')
  const pad = legacyBench ? 0 : tool.pad
  part('chuck', tx, 0, 39 - pad / 2, d.tray, d.tray, 10 - pad, 'light')
  if (pad) part('backing', tx, 0, d.deck - pad / 2, d.tray, d.tray, pad, 'slate')
  part('cross', tx, -130, 36, legacyBench ? 234 : 248, 26, 16, 'teal')
  for (const j of [-1, 1]) {
    group = 'finger' + j
    const x = tx + j * q.jaw
    part('sled', x, -130, 49, 22, 22, 10, 'charcoal')
    part('post', x, -130, 60, 16, 16, 12, 'orange')
    part('blade', x, -70, 68, 9, 130, 4, 'steel')
    part('pad', x, d.jawY, 60, 10, 14, 12, 'teal')
  }
  for (let i = 0; i < 3; i++) {
    const b = (i - 1) * d.pitch
    const { x, y, z } = head(q, i)
    const cx = x - d.toolOffset
    const X = d.beamZ
    group = 'frame' + i
    for (const j of [-1, 1]) {
      part('sole' + j, b + j * 108, d.railY, 21, 46, 48, 10, 'teal')
      part('column' + j, b + j * 108, d.railY, 142, 28, 28, 232, 'ivory')
      part('groove' + j, b + j * 108, 130, 142, 7, 2, 224, 'steel')
    }
    const press = i === 0 && !legacyBench
    part('rail', b + (press ? tool.offset : 0), d.railY, X, press ? tool.beam : d.beamWidth, 24, 24)
    part('stripe', b - 20, 145, 284, 210, 8, 4, 'steel')
    part('motor', b + 112, 145, 302, 34, 24, 40, 'charcoal')
    group = 'x' + i
    part('block', cx, 129, 278, d.blockWidth, 8, 40, 'charcoal')
    part('boom', cx, 0, 298, 24, 250, 20)
    part('guide', cx, 0, 310, 8, 248, 4, 'steel')
    part('end', cx, -128, 298, 26, 6, 22, 'orange')
    group = 'y' + i
    part('saddle', cx, y, 273, 26, 24, 30, 'slate')
    part('arm', cx + 5, y, 252, 34, 22, 12, 'teal')
    part('bearing', x, y, 322, 20, 22, 152, 'charcoal')
    part('axis', x, y, 410, 23, 23, 24, 'orange')
    group = 'tool' + i
    part('quill', x, y, (z + 61 + 246) / 2, 12, 12, 246 - z - 61, 'steel', 'round')
    part('cap', x, y, z + 58, 42, 28, 6, 'teal')
    const rise = press ? tool.shoe - d.plateZ : 0
    for (const j of [-1, 1])
      part('spacer' + j, x + j * 15, y, z + 43 + rise / 2, 8, 8, 24 - rise, 'steel', 'round')
    part('shoe', x, y, z + 28 + rise, 42, 28, 6, 'orange', i === 1 ? 'plate' : 'box')
    if (press) {
      part('stop', x, y, z + 46.5, 10, 10, 17, 'teal', 'round')
      part(
        'stylus',
        x,
        y,
        z + tool.shoe / 2,
        tool.radius * 2,
        tool.radius * 2,
        tool.shoe,
        'steel',
        'stylus',
      )
    } else if (i === 0) {
      part('hub', x, y, z + 21.5, 12, 18, 7, 'charcoal')
      part('roller', x, y, z + 9, 18, 12, 18, 'teal', 'wheel')
    } else if (i === 1) {
      part('stem', x, y, z + 16.5, 6, 6, 17, 'steel', 'round')
      part('cup', x, y, z + 4, d.cup, d.cup, 8, 'dark', 'round')
      part('tube', x, y, z + 41, 9, 9, 20, 'dark', 'round')
      part('outlet', x, y + 10.25, z + 48, 4.8, 11.5, 4.8, 'dark', 'wheel')
    } else {
      part('pin', x, y, z + 14.5, 6, 6, 21, 'steel', 'round')
      part('end', x, y, z + 2, 5, 5, 4, 'teal', 'round')
    }
  }
  return parts
}
