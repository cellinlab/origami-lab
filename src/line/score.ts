// A02. All coordinates refer to the original flat sheet, in mm.
import { Vector2 as V, type Vector3 } from 'three'
import { material, mm, triangles } from '../models/crane/pattern.ts'
import { simulate } from '../models/crane/fold.ts'
import { kamiGauge } from '../physics/kami.ts'

export const stylus = {
  radius: 2.5,
  gauge: kamiGauge,
  depth: 0.04,
  footprint: 1.2,
  border: 1.55,
  inset: 1.3,
  hover: 5,
  jaw: 110,
  beam: 292,
  offset: -20,
  shoe: 32,
  pad: 2,
}
export const contactZ = stylus.gauge - stylus.depth
// Sample intentional folds only. Omit transient relief hinges and wing shaping.
// The contacts are guides, not commands for a mountain/valley direction.
export const stages = [
  { name: '基折', steps: '02–05', poses: [1.25, 2.25, 3.4, 4.2] },
  { name: '正面', steps: '07–09', poses: [6.6, 7.25] },
  { name: '背面', steps: '10', poses: [9.16] },
  { name: '收窄', steps: '11–12', poses: [10.5, 11.5] },
  { name: '颈尾', steps: '13–16', poses: [14, 16] },
  { name: '鹤喙', steps: '17', poses: [16.1] },
]
type Edge = { a: V; b: V; stage: number }
function extract() {
  const xy = material.map((p) => p.clone().multiplyScalar(mm))
  const active = new Map<string, Edge>()
  stages.forEach(({ poses }, stage) => {
    for (const t of poses) {
      const p = simulate(t, true),
        normals = new Map<string, Vector3>()
      for (const { ids } of triangles) {
        const [a, b, c] = ids.map((i) => p[i])
        const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
        ids.forEach((i, j) => {
          const k = ids[(j + 1) % 3],
            key = [Math.min(i, k), Math.max(i, k)].join()
          const other = normals.get(key)
          if (!other) normals.set(key, n)
          else if (!active.has(key) && other.distanceTo(n) > 1e-6)
            active.set(key, { a: xy[i], b: xy[k], stage })
        })
      }
    }
  })
  return Array.from(active.values())
}
export const fragments = extract()
function join() {
  const lines: { dir: V; d: number; stage: number; ranges: number[][] }[] = []
  for (const { a, b, stage } of fragments) {
    const dir = b.clone().sub(a).normalize()
    if (dir.x < -1e-8 || (Math.abs(dir.x) < 1e-8 && dir.y < 0)) dir.negate()
    const d = dir.cross(a)
    let line = lines.find(
      (g) => g.dir.distanceTo(dir) < 1e-8 && Math.abs(g.d - d) < 1e-6 && g.stage === stage,
    )
    if (!line) {
      line = { d, dir, stage, ranges: [] }
      lines.push(line)
    }
    line.ranges.push([dir.dot(a), dir.dot(b)].sort((x, y) => x - y))
  }
  const rows: Edge[] = []
  for (const { dir, d, stage, ranges } of lines) {
    const spans: number[][] = []
    for (const [x, y] of ranges.sort((a, b) => a[0] - b[0])) {
      const prev = spans.at(-1)
      if (!prev || prev[1] < x - 1e-7) spans.push([x, y])
      else prev[1] = Math.max(prev[1], y)
    }
    const point = (x: number) => new V(-dir.y * d, dir.x * d).addScaledVector(dir, x)
    for (const [x, y] of spans) rows.push({ a: point(x), b: point(y), stage })
  }
  return rows
}
const planes = [new V(1, 1), new V(1, -1), new V(-1, 1), new V(-1, -1)].map((p) => p.normalize())
export const margin = (p: V) => 75 - Math.max(...planes.map((n) => n.dot(p)))
function trim({ a, b, stage }: Edge) {
  const dir = b.clone().sub(a).normalize()
  let lo = stylus.inset,
    hi = a.distanceTo(b) - stylus.inset
  for (const n of planes) {
    const u = dir.dot(n),
      gap = 75 - stylus.border - n.dot(a)
    if (u > 1e-9) hi = Math.min(hi, gap / u)
    else if (u < -1e-9) lo = Math.max(lo, gap / u)
    else if (gap < 0) throw Error('guide outside sheet')
  }
  if (hi <= lo) throw Error('short guide')
  return {
    a,
    b,
    stage,
    start: a.clone().addScaledVector(dir, lo),
    end: a.clone().addScaledVector(dir, hi),
    length: hi - lo,
  }
}
function plan() {
  const queue = join().map(trim),
    route: typeof queue = []
  let prev = new V()
  while (queue.length) {
    let index = 0,
      best = Infinity,
      flip = false
    const first = queue[0].stage
    queue.forEach(({ stage, start, end }, i) => {
      if (stage !== first) return
      const a = start.distanceTo(prev),
        b = end.distanceTo(prev)
      if (Math.min(a, b) < best) {
        index = i
        best = Math.min(a, b)
        flip = b < a
      }
    })
    const [q] = queue.splice(index, 1)
    if (flip) [q.start, q.end] = [q.end, q.start]
    route.push(q)
    prev = q.end
  }
  return route
}
export const guides = plan()
export const totalLength = guides.reduce((n, q) => n + q.length, 0)

// Prescribed reversible surface, supported by a following pad. Meridian at
// material radius r, offset by s along the actual unit normal of the midplane.
export function section(r: number, s: number, h: number) {
  const a = stylus.footprint,
    f = Math.max(0, 1 - (r / a) ** 2)
  const slope = (6 * h * r * f * f) / (a * a),
    dz = s / Math.hypot(1, slope)
  return { r: r - dz * slope, z: stylus.gauge / 2 - h * f ** 3 + dz }
}
export function contactBounds(h = stylus.depth) {
  const { radius: R, gauge: t, footprint: a } = stylus
  const curvature = (6 * h) / (a * a),
    slope = (6 * h * Math.sqrt(0.2) * 0.64) / a
  if (h < 0 || h >= t || !(curvature * (R + t / 2) < 1)) throw Error('stylus clearance')
  return {
    curvature,
    slope,
    maxStretch: Math.hypot(1, slope) + (t * curvature) / 2,
    minStretch: 1 - (t * curvature) / 2,
  }
}
