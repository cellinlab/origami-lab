import { Vector3 } from 'three'
import type { Track } from '../../src/physics/path.ts'
import { hingeList } from '../path/witness.ts'

type Normal = [Vector3, Vector3, Vector3]
type Coefficients = [number, number, number, number, number]
// Normal of a linearly moving triangle in degree-two Bernstein form.
function normal(p: Normal, q: Normal): Normal {
  const x = p[1].clone().sub(p[0]),
    y = p[2].clone().sub(p[0])
  const a = q[1].clone().sub(q[0]),
    b = q[2].clone().sub(q[0])
  const mid = x.clone().cross(b).lerp(a.clone().cross(y), 0.5)
  return [x.cross(y), mid, a.cross(b)]
}
function product([a, b, c]: Normal, [p, q, r]: Normal): Coefficients {
  return [
    a.dot(p),
    0.5 * (a.dot(q) + b.dot(p)),
    (a.dot(r) + 4 * b.dot(q) + c.dot(p)) / 6,
    0.5 * (b.dot(r) + c.dot(q)),
    c.dot(r),
  ]
}
// Only obtuse turns matter here. For c <= 0, (A·B)_i >= c sqrt(X_i Y_i)
// in coefficient space implies the same lower bound on normalized dots
// through the interval, by weighted Cauchy-Schwarz. X,Y are the degree-4
// coefficients of each squared normal length. Clamp acute bounds at 90°.
function limit(a: Normal, b: Normal, x: Coefficients, y: Coefficients) {
  let cos = 0
  const z = product(a, b)
  for (let i = 0; i < 5; i++) {
    if (!(x[i] > 0 && y[i] > 0)) throw Error('normal interval requires subdivision')
    cos = Math.min(cos, z[i] / Math.sqrt(x[i] * y[i]))
  }
  return (Math.acos(Math.max(-1, cos)) * 180) / Math.PI
}
export function envelope(track: Track) {
  let a = track.frame(0)
  const hinges = hingeList(a)
  const maxima = new Float64Array(hinges.length)
  const curve = []
  let peak = 0,
    span = -1,
    edge = [-1, -1]
  for (let k = 1; k < track.count; k++) {
    const b = track.frame(k)
    if (a.faces !== b.faces) throw Error('different topologies')
    const normals = a.faces.map(([i, j, l]) =>
      normal([a.x[i], a.x[j], a.x[l]], [b.x[i], b.x[j], b.x[l]]),
    )
    const sq = normals.map((n) => product(n, n))
    let bound = 0
    for (let h = 0; h < hinges.length; h++) {
      const [i, j, u, v] = hinges[h]
      const angle = limit(normals[i], normals[j], sq[i], sq[j])
      maxima[h] = Math.max(maxima[h], angle)
      bound = Math.max(bound, angle)
      if (angle > peak) {
        peak = angle
        span = k - 1
        edge = [u, v]
      }
    }
    curve.push(bound)
    a = b
  }
  const thresholds = [100, 110, 120, 130]
  return {
    peak,
    span,
    edge,
    thresholds,
    above: thresholds.map((t) => maxima.filter((a) => a > t).length),
    curve,
  }
}

// Complementary lower bound on the turn. For a negative numerator
// use the upper bound on the positive denominator (reverse sign).
// For an acute turn use the positive lower bound on the denominator.
export function obstruction(track: Track) {
  let a = track.frame(0)
  const hinges = hingeList(a)
  const worst = new Float64Array(hinges.length).fill(-1)
  const spans = []
  for (let k = 1; k < track.count; k++) {
    const b = track.frame(k)
    if (a.faces !== b.faces) throw Error('different topologies')
    const normals = a.faces.map(([i, j, l]) =>
      normal([a.x[i], a.x[j], a.x[l]], [b.x[i], b.x[j], b.x[l]]),
    )
    const sq = normals.map((n) => product(n, n))
    const lo = sq.map((s) => Math.min(...s)),
      hi = sq.map((s) => Math.max(...s))
    if (lo.some((v) => !(v > 0))) throw Error('normal interval requires subdivision')
    let dot = 1,
      id = 0
    for (let h = 0; h < hinges.length; h++) {
      const [i, j] = hinges[h]
      const max = Math.max(...product(normals[i], normals[j]))
      const den = max < 0 ? hi : lo
      const cos = Math.min(1, max / Math.sqrt(den[i] * den[j]) + 1e-10)
      worst[h] = Math.max(worst[h], cos)
      if (cos < dot) {
        dot = cos
        id = h
      }
    }
    spans.push({ dot, edge: hinges[id].slice(2) })
    a = b
  }
  const fixed = worst.reduce((j, x, i) => (x < worst[j] ? i : j), 0)
  return { fixed: { dot: worst[fixed], edge: hinges[fixed].slice(2) }, spans }
}

// Enclose the turn on one specified material hinge, including acute angles.
// Independent extrema of the degree-four dot products are conservative.
export function hingeRange(track: Track, faces: number[][]) {
  const at = (face: number[], k: number) =>
    face.map((i) => new Vector3().fromArray(track.series[k], 3 * i)) as Normal
  const angle = (v: number) => (Math.acos(Math.min(1, Math.max(-1, v))) * 180) / Math.PI
  const ranges = []
  for (let k = 1; k < track.count; k++) {
    const [a, b] = faces.map((f) => normal(at(f, k - 1), at(f, k)))
    const x = product(a, a),
      y = product(b, b),
      z = product(a, b)
    if (Math.min(...x, ...y) <= 0) throw Error('degenerate hinge interval')
    const lo = Math.sqrt(Math.min(...x) * Math.min(...y))
    const hi = Math.sqrt(Math.max(...x) * Math.max(...y))
    const v = Math.min(...z),
      w = Math.max(...z)
    ranges.push({
      min: angle(w / (w > 0 ? lo : hi) + 1e-10),
      max: angle(v / (v < 0 ? lo : hi) - 1e-10),
    })
  }
  return {
    min: Math.min(...ranges.map((r) => r.min)),
    max: Math.max(...ranges.map((r) => r.max)),
    ranges,
  }
}

// At a material vertex every incident face must accept the same director.
// Find the strongest two-face obstruction per time slab, allowing the pair
// to change between slabs. Faces need not share a whole edge.
export function normalConflict(track: Track, strain: number) {
  const first = track.frame(0)
  const incident = Array.from({ length: first.count }, () => [] as number[])
  first.faces.forEach((f, i) => f.forEach((v) => incident[v].push(i)))
  const upper = new Float64Array(first.count).fill(-1)
  let a = first
  for (let k = 1; k < track.count; k++) {
    const b = track.frame(k)
    if (a.faces !== b.faces) throw Error('different topologies')
    const normals = a.faces.map(([i, j, l]) =>
      normal([a.x[i], a.x[j], a.x[l]], [b.x[i], b.x[j], b.x[l]]),
    )
    const sq = normals.map((n) => product(n, n))
    const lo = sq.map((s) => Math.min(...s)),
      hi = sq.map((s) => Math.max(...s))
    if (lo.some((v) => !(v > 0))) throw Error('normal interval requires subdivision')
    for (let v = 0; v < incident.length; v++) {
      const star = incident[v]
      let smallest = 1
      for (let i = 0; i < star.length; i++)
        for (let j = 0; j < i; j++) {
          const x = star[i],
            y = star[j]
          const numerator = Math.max(...product(normals[x], normals[y]))
          const den = numerator < 0 ? hi : lo
          smallest = Math.min(smallest, numerator / Math.sqrt(den[x] * den[y]) + 1e-10)
        }
      upper[v] = Math.max(upper[v], smallest)
    }
    a = b
  }
  // If D is a vector spanning both surfaces, D·n and D·m are each
  // >= h, hence |D|/h >= 2/|n+m|. Repeat with a thinner projection.
  const ids: number[] = []
  const compressed: number[] = []
  let worst = 0
  for (let i = 0; i < upper.length; i++) {
    if (upper[i] < upper[worst]) worst = i
    const c = Math.sqrt((1 + upper[i]) / 2)
    if (!(c > 0)) throw Error('opposing normals')
    if (c * (1 + strain) < 1 - 1e-9) ids.push(i)
    if (c * (1 + strain) < 1 - strain - 1e-9) compressed.push(i)
  }
  // Round down for display, never increase a lower bound.
  const milli = ids.map((i) => Math.floor(1000 * Math.sqrt(2 / (1 + upper[i]))))
  return { ids, compressed, worst, milli, ratio: Math.sqrt(2 / (1 + upper[worst])) }
}
