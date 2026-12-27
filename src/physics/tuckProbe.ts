import { bill, mm, billSlope } from '../models/crane/pattern.ts'
import { angles, core, offset, radius, transverse, unbase } from './tuck.ts'
import { opened, inclination, increments, type reverseMesh } from './tuckMesh.ts'
import settings from './feed.json' with { type: 'json' }
export type TuckMesh = ReturnType<typeof reverseMesh>
export const station = [3.86, -1] as const
export function materialCoordinates(mesh: TuckMesh, flat: Float32Array) {
  const xy = Array.from({ length: flat.length / 3 }, (_, i) => {
    const [y, l] = unbase(flat[3 * i], flat[3 * i + 1], flat[3 * i + 2])
    return { x: bill * mm - l, y }
  })
  for (const [i, j] of mesh.parents)
    xy.push({ x: (xy[i].x + xy[j].x) / 2, y: (xy[i].y + xy[j].y) / 2 })
  if (xy.length !== mesh.count) throw Error('broken refinement')
  return xy
}

// Intersect a fixed through-line with both skins. Retain the source of
// each hit instead of deducing material identity from the observed rank.
export function section(
  mesh: TuckMesh,
  xy: ReturnType<typeof materialCoordinates>,
  a: number,
  b: number,
  pos = mesh.frame(mesh.steps),
  probe = { transverse, radius },
) {
  const hits = []
  const f = mesh.faces
  for (let i = 0; i < f.length; i += 3) {
    const x = f[i],
      y = f[i + 1],
      z = f[i + 2]
    const p = 3 * x,
      q = 3 * y,
      r = 3 * z
    const da = pos[q] - pos[p],
      db = pos[q + 1] - pos[p + 1],
      ea = pos[r] - pos[p],
      eb = pos[r + 1] - pos[p + 1]
    const det = da * eb - ea * db
    if (Math.abs(det) < 1e-14) continue
    const s = ((a - pos[p]) * eb - (b - pos[p + 1]) * ea) / det
    const t = ((b - pos[p + 1]) * da - (a - pos[p]) * db) / det
    const u = 1 - s - t
    if (Math.min(s, t, u) < 0) continue
    if (Math.min(s, t, u) < 1e-9) throw Error('ambiguous edge hit')
    const mix = (l: number, m: number, n: number) => l * u + m * s + n * t
    const X = mix(xy[x].x, xy[y].x, xy[z].x),
      Y = mix(xy[x].y, xy[y].y, xy[z].y)
    const j = mix(mesh.labels[x], mesh.labels[y], mesh.labels[z])
    const arm = mix(
      probe.transverse(mesh.rows[x]),
      probe.transverse(mesh.rows[y]),
      probe.transverse(mesh.rows[z]),
    )
    hits.push({
      z: mix(pos[p + 2], pos[q + 2], pos[r + 2]),
      sector: 5 + Math.floor((16 * Math.atan2(Y, X)) / Math.PI),
      label: 5 + Math.floor(j / 32),
      arm,
      side: Math.sign(det),
      x: X,
      y: Y,
    })
  }
  hits.sort((p, q) => p.z - q.z)
  const layers = []
  for (let i = 0; i < hits.length; i += 2) {
    const first = hits[i],
      last = hits[i + 1]
    if (
      !last ||
      first.side !== -1 ||
      last.side !== 1 ||
      first.z >= last.z ||
      first.sector !== last.sector ||
      first.label !== last.label ||
      Math.sign(first.arm) !== Math.sign(last.arm) ||
      Math.min(Math.abs(first.arm), Math.abs(last.arm)) < (probe.radius * Math.PI) / 2
    )
      throw Error('not a regular transverse section')
    layers.push({
      from: first.z,
      to: last.z,
      tip: first.arm > 0,
      sector: first.sector,
      label: first.label,
    })
  }
  return layers
}

// Check the mid-surface on the spine 6 mm either side of the junction.
// Differentiate Z at U=0, v=0. Far from the oblique bends, dE/dU
// and dy/dU vanish. Only the through-line tangent remains.
export function witness(i: number) {
  const h = inclination(i),
    { turn, fold } = angles(h)
  const d = fold / 2
  const jd = Math.sqrt(1 - (Math.cos(h) / Math.hypot(1, billSlope)) ** 2)
  const change = (jd * radius * (Math.sin(d) - d * Math.cos(d)) * Math.PI) / (2 * core)
  return { turn, fold, stretch: (1 - offset) * change, compression: (1 + offset) * change }
}
export function straddle(read: (i: number) => { compression: number } = witness) {
  const after = Array.from({ length: increments + 1 }, (_, i) => i).find(
    (i) => read(i).compression > settings.limit,
  )
  if (!after) throw Error('no witness crossing')
  return [opened + after - 1, opened + after] as const
}
