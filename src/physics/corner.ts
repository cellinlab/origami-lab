import { Vector3 } from 'three'
import { bill, mm, triangles, material } from '../models/crane/pattern.ts'
import { simulate } from '../models/crane/fold.ts'
import { span } from './square.ts'
import { gauge, screen } from './prefold.ts'
import type { Sheet } from './body.ts'

const cells = 24,
  m = cells + 3,
  stride = 3 * m * m,
  root = Math.SQRT2
export const pitch = 150 / 112,
  length = pitch * cells,
  join = 143,
  meshSize = 72
export type Piece = 'wing' | 'neck'
export function original(piece: Piece, a: number, b: number) {
  return piece === 'wing'
    ? new Vector3((a - b) / root, (a + b - 150) / root, 0)
    : new Vector3((a + b - 150) / root, (b - a) / root, 0)
}

export function decodeCorner(data: ArrayBuffer, piece: Piece) {
  if (data.byteLength < 16) throw Error('missing corner header')
  const [magic, n, count, scale] = new Uint32Array(data, 0, 4)
  if (
    magic !== 0x314e524f ||
    n !== cells ||
    count <= join ||
    count > 2000 ||
    scale !== 2 ** 22 ||
    data.byteLength !== 16 + count * 8 + (count + 1) * stride * 4
  )
    throw Error('corner dimensions')
  const times = new Float64Array(data, 16, count)
  const start = 16 + 8 * count
  const first = new Float64Array(data, start, stride)
  const record = new Int32Array(data, start + 8 * stride)
  if (
    !first.every((x) => Number.isFinite(x) && Math.abs(x) < 200) ||
    times[0] !== 5.9 ||
    times[join] !== 9 ||
    times[count - 1] !== (piece === 'wing' ? 9 : 17) ||
    !times.every((v, i) => Number.isFinite(v) && (!i || v >= times[i - 1]))
  )
    throw Error('corner timeline')
  function poles(i: number) {
    if (!(Number.isInteger(i) && i >= 0 && i < count)) throw RangeError('corner knot')
    if (!i) return first.slice()
    return Float64Array.from(record.subarray((i - 1) * stride, i * stride), (x) => x / scale)
  }
  function at(t: number) {
    if (!(t >= 0 && t <= 1)) throw RangeError('corner time')
    const phase = t * (count - 1)
    const k = Math.min(Math.floor(phase), count - 2),
      f = phase - k
    const p = poles(k),
      q = poles(k + 1)
    for (let j = 0; j < stride; j++) p[j] += f * (q[j] - p[j])
    function evaluate(u: ReturnType<typeof span>, v: ReturnType<typeof span>) {
      const center = new Vector3(),
        du = new Vector3(),
        dv = new Vector3()
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const o = 3 * ((i + u.i) * m + v.i + j)
          const w = u.w[i] * v.w[j],
            r = (u.d[i] * v.w[j]) / pitch,
            s = (u.w[i] * v.d[j]) / pitch
          for (let z = 0; z < 3; z++) {
            center.setComponent(z, center.getComponent(z) + p[o + z] * w)
            du.setComponent(z, du.getComponent(z) + p[o + z] * r)
            dv.setComponent(z, dv.getComponent(z) + p[o + z] * s)
          }
        }
      return { center, normal: du.cross(dv).normalize() }
    }
    const frame = (a: number, b: number) => evaluate(span(a / pitch, cells), span(b / pitch, cells))
    function grid(n: number): Sheet {
      if (!Number.isInteger(n) || n < 2 || n > 256) throw RangeError('corner subdivisions')
      const w = Array.from({ length: n + 1 }, (_, i) => span((i * cells) / n, cells))
      const u: Vector3[] = [],
        x: Vector3[] = [],
        d: Vector3[] = [],
        faces: Sheet['faces'] = []
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) {
          const { center, normal } = evaluate(w[i], w[j])
          u.push(original(piece, (length * i) / n, (length * j) / n))
          x.push(center)
          d.push(normal.multiplyScalar(gauge / 2))
          if (i < n && j < n) {
            const r = i * (n + 1) + j
            faces.push([r, r + n + 1, r + n + 2], [r, r + n + 2, r + 1])
          }
        }
      return { u, x, d, faces, count: x.length, seed: u }
    }
    return { grid, frame }
  }
  return { piece, count: count - 1, times, at, poles }
}
export type Corner = ReturnType<typeof decodeCorner>
export function correlate(wing: Corner, neck: Corner) {
  if (
    wing.piece !== 'wing' ||
    neck.piece !== 'neck' ||
    !wing.times.slice(0, join + 1).every((v, i) => neck.times[i] === v)
  )
    throw Error('inconsistent corner phases')
  // Hold the neck while settling the wing. After that the wing stays
  // fixed, including during the independent precrease and inside reverse.
  const count = wing.count + neck.count - join
  const times = [...wing.times, ...neck.times.slice(join + 1)]
  function sample(t: number) {
    if (!(t >= 0 && t <= count)) throw RangeError('outside combined path')
    const k = Math.min(Math.floor(t), count - 1)
    return {
      wing: Math.min(t, wing.count) / wing.count,
      neck: (Math.min(t, join) + Math.max(0, t - wing.count)) / neck.count,
      time: times[k] + (times[k + 1] - times[k]) * (t - k),
    }
  }
  return { count, times, sample }
}

function lookup(piece: Piece, a: number, b: number) {
  const p = original(piece, a, b).divideScalar(mm)
  for (const { ids } of triangles) {
    const [r, s, t] = ids.map((i) => material[i])
    const u = s.clone().sub(r),
      v = t.clone().sub(r),
      d = u.cross(v)
    const j = ((p.x - r.x) * v.y - (p.y - r.y) * v.x) / d,
      l = (u.x * (p.y - r.y) - u.y * (p.x - r.x)) / d
    if (Math.min(1 - j - l, j, l) >= -1e-8) return { ids, j, l, a, b }
  }
  throw Error('point outside crease pattern')
}

function ideal(piece: Piece, time: number) {
  const pose = simulate(piece === 'wing' ? Math.min(9, Math.max(6, time)) : Math.max(6, time))

  return ({ ids, j, l }: ReturnType<typeof lookup>) =>
    pose[ids[0]]
      .clone()
      .multiplyScalar(1 - j - l)
      .addScaledVector(pose[ids[1]], j)
      .addScaledVector(pose[ids[2]], l)
}
// Return to the original material, not the nearest spatial point in
// a folded packet. Precompute the same 25x25 probes for both paths.
export function targets(piece: Piece) {
  const probes = Array.from({ length: (cells + 1) ** 2 }, (_, k) => {
    const a = Math.floor(k / (cells + 1)) * pitch,
      b = (k % (cells + 1)) * pitch
    return lookup(piece, a, b)
  })
  return (state: ReturnType<Corner['at']>, time: number) => {
    const point = ideal(piece, time)
    let max = 0,
      total = 0,
      tip = 0
    for (const probe of probes) {
      const { a, b } = probe
      const target = point(probe)
      const e = state.frame(a, b).center.distanceTo(target)
      max = Math.max(max, e)
      total += e
      if (!a && !b) tip = e
    }
    return { mean: total / probes.length, max, tip }
  }
}

function turn(spine: (s: number) => Vector3) {
  const p = spine(bill * mm),
    u = spine(0).sub(p),
    v = p.clone().sub(spine(2 * bill * mm))
  return (Math.atan2(v.x * u.y - v.y * u.x, u.x * v.x + u.y * v.y) * 180) / Math.PI
}
export function heading(state: ReturnType<Corner['at']>) {
  return turn((s) => state.frame(s / root, s / root).center)
}
export function tutorialHeading(time: number) {
  const point = ideal('neck', time)
  return turn((s) => point(lookup('neck', s / root, s / root)))
}

// A material-point witness on the original, independently fitted paths.
// The wing and neck were displaced by +/- half the offset before quantization.
export const witness = {
  k: 3,
  wing: [0.0073148454044814504, 7.725068487834547],
  neck: [9.241144809969457, 2.995338253604201],
  offset: [1.9626459371951162, 0, 1.5574599362692445],
} as const

export const reachKnot = 140
export function measuringLine(
  wing: Corner,
  neck: Corner,
  phase: ReturnType<ReturnType<typeof correlate>['sample']>,
  k: number,
) {
  const a = wing.at(phase.wing),
    b = neck.at(phase.neck)
  if (k === witness.k) return [a.frame(...witness.wing).center, b.frame(...witness.neck).center]
  return [a.frame(0, length).center, b.frame(length, 0).center]
}

// Count intersections with the tessellated midsurface at the actual
// tutorial coordinates. Deduplicate hits on shared triangle boundaries.
export function coverage(field: Corner, time: number, resolution = meshSize) {
  const wing = field.piece === 'wing'
  const step = wing ? 9 : 17
  const k = time === step ? field.count : field.times.indexOf(time)
  if (k < 0 || (wing ? time !== 9 : ![16, 16.2, 17].includes(time)))
    throw RangeError('not a stack endpoint')
  const { faces, x } = field.at(k / field.count).grid(resolution)
  const point = ideal(field.piece, time),
    width = resolution + 1
  const angle = Math.PI / (wing ? 8 : 16)
  const samples = 21,
    expected = wing ? 2 : 8
  const counts: number[] = []
  let complete = 0,
    correct = 0
  for (let i = 0; i < samples; i++)
    for (let j = 0; j < samples; j++) {
      const r = 6 + 0.4 * i,
        theta = (0.1 + 0.04 * j) * angle
      const ref = point(lookup(field.piece, r * Math.cos(theta), r * Math.sin(theta)))
      const hits: { z: number; id: number }[] = []
      for (const [l, m, n] of faces) {
        const u = x[l],
          v = x[m],
          w = x[n]
        const px = ref.x - u.x,
          py = ref.y - u.y
        const det = (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x)
        if (Math.abs(det) < 1e-12) continue
        const s = (px * (w.y - u.y) - py * (w.x - u.x)) / det,
          t = (py * (v.x - u.x) - px * (v.y - u.y)) / det
        if (Math.min(s, t, 1 - s - t) < -1e-9) continue
        const z = u.z + (v.z - u.z) * s + (w.z - u.z) * t
        if (hits.some((h) => Math.abs(z - h.z) < 1e-8)) continue
        const mix = (f: (q: number) => number) => f(l) * (1 - s - t) + f(m) * s + f(n) * t
        const a = mix((q) => Math.floor(q / width)),
          b = mix((q) => q % width)
        hits.push({ z, id: Math.floor(Math.atan2(b, a) / angle) })
      }
      counts.push(hits.length)
      if (
        hits.length !== expected ||
        new Set(hits.map((h) => h.id)).size !== expected ||
        hits.some((h) => h.id >= expected)
      )
        continue
      complete++
      hits.sort((a, b) => b.z - a.z)
      // Just before closure the front group precedes the back. Coincident
      // ideal facets within a group cannot prescribe a strict total order.
      if ((wing || time === 17) && hits.every((h, j) => j < expected / 2 === h.id < expected / 2))
        correct++
    }
  return {
    expected,
    rays: counts.length,
    min: Math.min(...counts),
    max: Math.max(...counts),
    complete,
    correct: wing || time === 17 ? correct : null,
  }
}

// Trace the perimeter of the *same material region* on the zero-thickness lesson.
export function tutorialBorder(piece: Piece) {
  const side = Array.from({ length: 64 }, (_, k) => (k * length) / 64)
  const edge = [
    ...side.map((a) => [a, 0]),
    ...side.map((b) => [length, b]),
    ...side.map((a) => [length - a, length]),
    ...side.map((b) => [0, length - b]),
    [0, 0],
  ]
  const probes = edge.map(([a, b]) => lookup(piece, a, b))
  return (time: number) => probes.map(ideal(piece, time))
}

// A necessary condition for two fixed marks to achieve a prescribed
// change in surface normal. It requires neither concentric bends nor a
// planar cross-section. Derivation and assumptions in specs/CORNER.md.
export function normalBudget(piece: Piece, radius = 10, d = gauge, strain = screen) {
  if (!(radius > 0 && radius <= 14 && d > 0 && Number.isFinite(d) && strain > 0 && strain < 1))
    throw RangeError('normal budget')
  const angle = Math.PI / (piece === 'wing' ? 8 : 16)
  const distance = 2 * radius * Math.sin(angle / 2)
  const rate = (2 * strain) / (d * (1 - strain))
  const needed = Math.PI / rate
  return { distance, rate, needed, angle: Math.min(180, (distance * rate * 180) / Math.PI) }
}
