// Upper bound for every inter-crop chord, including between knots.
// In the original chart the axial separation is 150 - b_w - a_n.
// Split this into 75 - b_w and 75 - a_n. Find a single world point
// within those distances of both crops. The triangle inequality and
// the shared nonnegative Bernstein weights give the result everywhere.
import { type Corner, correlate, length } from '../../src/physics/corner.ts'

const cells = 24,
  n = cells + 3,
  m = cells * 3 + 1
const weights = [
  [1, 4, 1, 0],
  [0, 4, 2, 0],
  [0, 2, 4, 0],
  [0, 1, 4, 1],
]
const rows = Array.from({ length: m }, (_, k) => {
  const i = Math.min(cells - 1, Math.floor(k / 3))
  return { i, b: weights[k - 3 * i] }
})
function bezier(p: Float64Array) {
  const q = new Float64Array(3 * m * n)
  const out = new Float64Array(3 * m * m)
  for (let r = 0; r < m; r++) {
    const { i, b } = rows[r]
    for (let t = 0; t < 4; t++)
      for (let j = 0; j < 3 * n; j++) q[3 * n * r + j] += (p[3 * n * (i + t) + j] * b[t]) / 6
  }
  for (let r = 0; r < m; r++)
    for (let s = 0; s < m; s++) {
      const { i, b } = rows[s]
      for (let t = 0; t < 4; t++)
        for (let j = 0; j < 3; j++)
          out[(m * r + s) * 3 + j] += (q[(n * r + i + t) * 3 + j] * b[t]) / 6
    }
  return out
}
function maximum(p: Float64Array, center: number[], wing: boolean) {
  let top = 0
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const u = (i * m + j) * 3
      const d = 75 - (length * (wing ? j : i)) / (m - 1)
      const r = (p[u] - center[0]) ** 2 + (p[u + 1] - center[1]) ** 2 + (p[u + 2] - center[2]) ** 2
      top = Math.max(top, r / (d * d))
    }
  return Math.sqrt(top)
}
export function reach(wing: Corner, neck: Corner) {
  const path = correlate(wing, neck)
  let ratio = 0,
    index = -1
  for (let k = 0; k <= path.count; k++) {
    const phase = path.sample(k)
    const w = bezier(wing.poles(Math.round(phase.wing * wing.count)))
    const n = bezier(neck.poles(Math.round(phase.neck * neck.count)))
    const center = [0, 1, 2].map((j) => (w[3 * (m - 1) + j] + n[3 * m * (m - 1) + j]) / 2)
    const v = Math.max(maximum(w, center, true), maximum(n, center, false))
    if (!Number.isFinite(v)) throw Error('invalid reach')
    if (v > ratio) {
      ratio = v
      index = k
    }
  }
  return { ratio, index }
}
