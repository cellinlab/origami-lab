import {
  edgePoint,
  edgeRing,
  edgeSteps,
  sideSite,
  tipOnly,
  seatDepth,
} from '../src/line/edgeCup.ts'
import { vertices, indices } from '../src/line/skins.ts'
import { curlDrive } from './curlDrive.ts'
import { reverseSheet } from './reverseSheet.ts'
import { lineSheet } from './lineSheet.ts'
type Sheet = ReturnType<typeof curlDrive>['path']
const n = 225,
  N = n * n
const radius = 1.55
// Projected catchment of a side cup. In the translating tool frame the
// whole triangle stays in the hull of the six endpoint vertices. For
// non-local material, require clearance below the uncompressed rim.
export function verifyEdge(path: Sheet, display: boolean) {
  const tri = indices().all.array
  const mesh = (k: number) => {
    const v = vertices(path.poles(tipOnly + k))
    return display ? Float64Array.from(Float32Array.from(v)) : v
  }
  // During XY travel the uncompressed tips are at Z=153. Check the
  // two routing corridors in full, including the lip overhang. Vertical
  // seating at the end uses the same supported footprint as the first knot.
  let approach = Infinity
  const held = mesh(0),
    centre = edgePoint(held, 1)
  for (let f = 0; f < tri.length; f += 3) {
    const face = [tri[f], tri[f + 1], tri[f + 2]]
    const x = face.map((i) => Math.abs(held[3 * i])),
      y = face.map((i) => held[i * 3 + 1])
    if (Math.max(...y) < centre.y - radius || Math.max(...x) < centre.x - radius) continue
    if (Math.max(...x) < 51 - radius && Math.min(...y) > centre.y + radius) continue
    approach = Math.min(approach, ...face.map((i) => 153 - 124 + held[i * 3 + 2]))
  }
  if (!(approach > 0 && approach < Infinity)) throw Error('edge approach')
  let low = Infinity,
    high = -Infinity,
    drift = 0,
    degree = Infinity,
    gaps = Infinity,
    checked = 0
  let a = mesh(0)
  for (let k = 1; k <= edgeSteps; k++) {
    const b = mesh(k)
    for (const side of [1, -1]) {
      const p = edgePoint(a, side),
        q = edgePoint(b, side)
      const [i, j] = side > 0 ? sideSite : [sideSite[1], sideSite[0]]
      for (const [v, center] of [
        [a, p],
        [b, q],
      ] as const) {
        for (let m = 0; m < edgeRing.length; m++) {
          const r = edgePoint(v, side, m).sub(center)
          low = Math.min(low, r.z + seatDepth)
          high = Math.max(high, r.z + seatDepth)
          drift = Math.max(drift, Math.hypot(r.x, r.y))
        }
      }
      for (let f = 0; f < tri.length; f += 3) {
        const l = 3 * tri[f],
          m = 3 * tri[f + 1],
          u = 3 * tri[f + 2]
        if (
          Math.min(-a[l] - p.x, -a[m] - p.x, -a[u] - p.x, -b[l] - q.x, -b[m] - q.x, -b[u] - q.x) >
            radius ||
          Math.max(-a[l] - p.x, -a[m] - p.x, -a[u] - p.x, -b[l] - q.x, -b[m] - q.x, -b[u] - q.x) <
            -radius ||
          Math.min(
            a[l + 1] - p.y,
            a[m + 1] - p.y,
            a[u + 1] - p.y,
            b[l + 1] - q.y,
            b[m + 1] - q.y,
            b[u + 1] - q.y,
          ) > radius ||
          Math.max(
            a[l + 1] - p.y,
            a[m + 1] - p.y,
            a[u + 1] - p.y,
            b[l + 1] - q.y,
            b[m + 1] - q.y,
            b[u + 1] - q.y,
          ) < -radius
        )
          continue
        checked++
        const local = (id: number) =>
          Math.abs((id % n) - i) < 8 && Math.abs(Math.floor((id % N) / n) - j) < 8
        if (!local(tri[f]) || !local(tri[f + 1]) || !local(tri[f + 2])) {
          const gap =
            Math.min(
              a[l + 2] + p.z,
              a[m + 2] + p.z,
              a[u + 2] + p.z,
              b[l + 2] + q.z,
              b[m + 2] + q.z,
              b[u + 2] + q.z,
            ) - seatDepth
          if (gap <= 0) throw Error('foreign layer ' + [side, k, l / 3, m / 3, u / 3, gap])
          gaps = Math.min(gaps, gap)
          continue
        }
        // Projection determinant is quadratic through time. Bound it
        // with all three Bernstein coefficients, including the mixed one.
        const delta = (v: Float64Array, t: number) => [v[l] - v[t], v[t + 1] - v[l + 1]]
        const x = delta(a, m),
          X = delta(b, m),
          y = delta(a, u),
          Y = delta(b, u)
        const sign = tri[f] < N ? 1 : -1
        const det = (x: number[], y: number[]) => sign * (x[0] * y[1] - x[1] * y[0])
        degree = Math.min(degree, det(x, y), det(X, Y), 0.5 * (det(x, Y) + det(X, y)))
      }
    }
    a = b
  }
  if (!(low > 0 && high < 2.5 && drift < radius && degree > 1e-6 && Number.isFinite(gaps)))
    throw Error('side lip ' + [low, high, drift, degree, gaps])
  return { approach, low, high, drift, degree, gaps, checked }
}
if (import.meta.main) {
  const { path } = curlDrive(reverseSheet(lineSheet()))
  for (const gpu of [false, true]) console.log(verifyEdge(path, gpu))
}
