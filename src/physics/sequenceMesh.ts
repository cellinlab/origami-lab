import { chart, cols, feedMesh, knots, support } from './feed.ts'
import { assembly, perTurn, pressing, pressSteps } from './sequence.ts'
import { gauge } from './prefold.ts'
const w = 2 * cols - 1

export function connect(rows: number, w = 2 * cols - 1) {
  const faces: number[] = [],
    rim: number[] = []
  const h = (rows + 1) * w
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < w - 1; j++) {
      const a = i * w + j,
        b = a + w
      faces.push(a, b, a + 1, b, b + 1, a + 1, a + h, a + 1 + h, b + h, b + h, a + 1 + h, b + 1 + h)
    }
  for (let i = w - 1; i > 0; i--) rim.push(i)
  for (let i = 0; i < rows; i++) rim.push(i * w)
  for (let i = 0; i < w - 1; i++) rim.push(h - w + i)
  for (let i = rows; i > 0; i--) rim.push((i + 1) * w - 1)
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length]
    faces.push(a, b + h, b, a, a + h, b + h)
  })
  return faces
}
export function sequenceMesh() {
  const q = chart(),
    f = feedMesh(),
    last = f.half / w - 1
  const source = f.pairs.map(([u, v]) => ({
    x: (q[u].x + q[v].x) * 0.5,
    y: (q[u].y + q[v].y) * 0.5,
  }))
  const raw: { x: number; y: number; z: number }[] = []
  // Split in the direction normal to the oblique axis. Dense near the
  // final small radius, coarse on straight tails. Keep both cut rims.
  const seq: number[] = []
  for (let s = 0; s < support; s += 0.063 * Math.sqrt(Math.max(1, s / 0.59))) seq.push(s)
  const grid = [
    -99,
    -support,
    ...seq
      .slice(1)
      .reverse()
      .map((x) => -x),
    ...seq,
    support,
    99,
  ]
  const base: typeof f.points = []
  for (const side of [0, f.half])
    for (const b0 of grid)
      for (let j = 0; j < w; j++) {
        const a0 = side + j
        const lo = f.points[a0 + last * w],
          hi = f.points[a0]
        const b =
          b0 === -99 ? lo.b : b0 === 99 ? hi.b : b0 > 6 ? 6 + ((b0 - 6) * (hi.b - 6)) / 4.55 : b0
        let k = 0
        while (k < last - 1 && f.points[a0 + (k + 1) * w].b > b) k++
        const L = f.points[a0 + k * w],
          R = f.points[a0 + (k + 1) * w]
        const t = (b - L.b) / (R.b - L.b)
        if (!(t >= -1e-8 && t <= 1 + 1e-8)) throw Error('mesh outside neck')
        // Pull each vertex back to the flat corner. The b cuts on
        // the two skins need not correspond to the same material point.
        const l = source[j + k * w],
          r = source[j + (k + 1) * w]
        raw.push({
          x: (1 - t) * l.x + t * r.x,
          y: (1 - t) * l.y + t * r.y,
          z: side ? -gauge / 2 : gauge / 2,
        })
        base.push({ a: L.a + (R.a - L.a) * t, b, z: L.z + (R.z - L.z) * t })
      }
  // Rows follow increasing b here (root to tip), opposite to
  // increasing material radius on the original chart. Orient outward.
  const outward = connect(grid.length - 1)
  for (let i = 0; i < outward.length; i += 3) {
    const a = outward[i]
    outward[i] = outward[i + 1]
    outward[i + 1] = a
  }
  const second = {
    faces: outward,
    positions: base,
    count: base.length,
    steps: knots + pressSteps,
    frame(k: number) {
      const { map } = pressing(k)
      const out = new Float32Array(3 * base.length)
      base.forEach((v, i) => {
        const p = map(v)
        out[3 * i] = p.x
        out[3 * i + 1] = p.y
        out[3 * i + 2] = p.z
      })
      return out
    },
  }
  const first = {
    faces: outward,
    count: base.length,
    steps: perTurn * 7,
    frame(k: number) {
      const { at } = assembly(k)
      const out = new Float32Array(3 * raw.length)
      raw.forEach((v, i) => {
        const { a, b, z } = at(v.x, v.y, v.z)
        out[3 * i] = a
        out[3 * i + 1] = b
        out[3 * i + 2] = z
      })
      if (k === perTurn * 7) {
        // Snap round-off at the common knot to a bit-identical pose.
        const shared = second.frame(0)
        if (out.some((v, i) => Math.abs(v - shared[i]) > 1e-10))
          throw Error('discontinuous handoff')
        return shared
      }
      return out
    },
  }
  return { first, second, columns: w, raw }
}
