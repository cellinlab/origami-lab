import { Vector3 } from 'three'
import { reliefResolution as n, type Petal } from './petal.ts'
import { gauge } from './prefold.ts'
import probe from './contactWindow.json' with { type: 'json' }

const [a, b] = probe.centres.map((p) => new Vector3().fromArray(p))
const origin = a.clone().lerp(b, 0.5)
const z = b.clone().sub(a).normalize()
const y = z
  .clone()
  .cross(new Vector3(1, 0, 0))
  .normalize()
const x = y.clone().cross(z)
const half = probe.half[0]
export const outline = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
].map(([u, v]) =>
  origin
    .clone()
    .addScaledVector(x, u * half)
    .addScaledVector(y, v * half),
)

// Intersect y=0 in the fixed 5 mm inspection window. Reconstruct only
// the cells needed here. window.py bounds every candidate vertex within
// 5.86 mm in material space. No curved surface or spline fit in the cut.
export function section(path: Petal, k: number) {
  if (path.fork !== 400 || k < 400 || k > path.count) throw RangeError('outside contact window')
  const start = path.at(Math.floor(k) / path.count)
  const end = k % 1 ? path.at(Math.ceil(k) / path.count) : start
  function line([u, v]: number[], side: number) {
    const row = Math.round((v * n) / 150),
      col = Math.round((u * n) / 150)
    function point(i: number, j: number) {
      const p = new Vector3(
        ((i - j) * 150) / (Math.SQRT2 * n),
        ((i + j - n) * 150) / (Math.SQRT2 * n),
        (side * gauge) / 2,
      )
      const world = start.map(p)
      if (start !== end) world.lerp(end.map(p), k % 1)
      world.sub(origin)
      return new Vector3(world.dot(x), world.dot(y), world.dot(z))
    }
    const pts: Vector3[] = []
    function edge(a: Vector3, b: Vector3) {
      if (a.y > 0 === b.y > 0) return
      if (Math.max(Math.abs(a.z), Math.abs(b.z)) >= probe.half[2]) return
      pts.push(a.clone().lerp(b, a.y / (a.y - b.y)))
    }
    // Each projected triangle has one orientation throughout the window.
    // Cut each shared edge once, then sort the resulting polyline in x.
    let previous: Vector3[] = []
    for (let j = row - 10; j <= row + 10; j++) {
      const current: Vector3[] = []
      for (let i = col - 10; i <= col + 10; i++) {
        const q = point(i, j)
        const s = current.length
        if (s) edge(current[s - 1], q)
        if (previous.length) {
          edge(previous[s], q)
          if (s) {
            if ((i + j) % 2) edge(previous[s], current[s - 1])
            else edge(previous[s - 1], q)
          }
        }
        current.push(q)
      }
      previous = current
    }
    pts.sort((a, b) => a.x - b.x)
    function cut(at: number) {
      const i = pts.findIndex((p) => p.x >= at)
      if (i <= 0) throw Error('missing section')
      const a = pts[i - 1],
        b = pts[i]
      return a.clone().lerp(b, (at - a.x) / (b.x - a.x))
    }
    return {
      depth: cut(0).z,
      points: [cut(-half), ...pts.filter((v) => Math.abs(v.x) < half), cut(half)],
    }
  }
  const lines = [
    line(probe.uv[0], 1),
    line(probe.uv[0], -1),
    line(probe.uv[1], -1),
    line(probe.uv[1], 1),
  ]
  const gap = lines[2].depth - lines[1].depth
  const band = (i: number) => [...lines[i].points, ...lines[i + 1].points.slice().reverse()]
  return { lines, gap, bands: [band(0), band(2)] }
}
