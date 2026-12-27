import {
  pleat,
  last,
  reach,
  rim,
  root,
  start,
  end,
  rollStart,
  reverse,
  flat,
  intercept,
  half,
} from './pleat.ts'

// The fold is translational in X. Two endpoints at fixed Y reproduce
// the entire ruling of the clipped square. Split on every corner.
export function pleatMesh(size = 0.14) {
  const split = [
    0,
    reach,
    start,
    end,
    rollStart,
    reverse,
    flat,
    intercept - end,
    2 * rim - root,
    intercept - start,
    rim,
  ].sort((a, b) => a - b)
  const pos = [0]
  for (let i = 1; i < split.length; i++) {
    const a = split[i - 1],
      b = split[i]
    const n = Math.ceil((b - a) / size)
    for (let j = 1; j <= n; j++) pos.push(j === n ? b : a + ((b - a) * j) / n)
  }
  const levels = [
    ...pos
      .slice(1)
      .reverse()
      .map((x) => -x),
    ...pos,
  ]
  const rows: { x: number; y: number; z: number }[] = []
  const lines = levels.map((y) => {
    const low = Math.abs(y),
      high = Math.min(root, 2 * rim - low)
    const l = rows.push({ x: low, y, z: half }) - 1
    const r = low === high ? l : rows.push({ x: high, y, z: half }) - 1
    return { l, r }
  })
  const m = rows.length
  for (let j = 0; j < m; j++) rows.push({ ...rows[j], z: -half })
  const faces: number[] = []
  function skin(a: number, b: number, c: number) {
    if (a !== b && a !== c && b !== c) faces.push(a, b, c, c + m, b + m, a + m)
  }
  function wall(a: number, b: number) {
    faces.push(a, a + m, b, b, a + m, b + m)
  }
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1],
      b = lines[i]
    skin(a.l, a.r, b.l)
    skin(b.l, a.r, b.r)
    wall(b.l, a.l)
    wall(a.r, b.r)
  }
  const count = rows.length
  function frame(k: number) {
    const { at } = pleat(k)
    const out = new Float32Array(count * 3)
    rows.forEach(({ x, y, z }, j) => {
      const { v, u } = at(y, z)
      out.set([x, v, u], 3 * j)
    })
    return out
  }
  return { rows, lines, levels, count, faces, frame, steps: last }
}

import { guide, compact, finish } from './guide.ts'
export function guideMesh() {
  const mesh = pleatMesh()
  function frame(k: number) {
    if (k >= compact) return mesh.frame(k - compact)
    const { at, material } = guide(k)
    const out = new Float32Array(3 * mesh.count)
    mesh.rows.forEach(({ x, y, z }, i) => {
      const p = material(x, y),
        v = at(p.x, p.y, z)
      out.set([v.x, v.v, v.u], i * 3)
    })
    return out
  }
  return { ...mesh, frame, steps: finish }
}
