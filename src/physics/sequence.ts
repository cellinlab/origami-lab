// The seven return bands on the neck corner. Coordinates in mm.
// A single annular piece goes from flat stock to feed.ts's initial chart.
import { bill, mm, billSlope as m } from '../models/crane/pattern.ts'
import { drive, knots, support, spineHeight, type Field } from './feed.ts'
import { gauge } from './prefold.ts'
import report from './feed.json' with { type: 'json' }
import { neck, type Base } from './wrap.ts'
const { PI, sin, cos, abs, hypot } = Math
const u = PI / 16,
  p = report.pitch
const { q } = neck(p, true)
const width = [1.75, 1.5, 0.5, 0.5].map((w) => w * p * PI)
const angles = width.map((w, j) => {
  const [x, y] = q[j]
  const end = j % 2 ? x * cos(u) - y * sin(u) : -x
  return { w, j, end, start: end - w, nx: -sin(j * u), ny: cos(j * u) }
})

// Each stage changes one degree of freedom. The first two secondary
// folds are reused after opening each kite precrease. The axial frame
// follows the bisector, so rigid motions of the whole crop disappear.
export const perTurn = 24,
  pressSteps = 24
const states = [
  [0, 0, 0, 0, 0],
  [1, 0, 0, 0, 0],
  [1, 1, 0, 0, 0],
  [1, 1, 1, 0, 0],
  [1, 1, 1, 1, 0],
  [1, 1, 1, 1, 1],
  [0, 1, 1, 1, 1],
  [-1, 1, 1, 1, 1],
]
export const path = [0, 1, 2, 1, 2, 3, 2, 3, 4, 5, 6, 7]
export const straight = (path.length - 1) * perTurn
export const folded = straight + knots,
  tight = folded + pressSteps,
  done = tight + knots + pressSteps
export const radius = 4 * p
export const scaleMin = (radius * PI) / report.width
export function position(k: number) {
  if (!(k >= 0 && k <= done)) throw RangeError('sequence position')
  const j = Math.min(k, 2 * tight - k) - straight
  if (j > 0) return { assembly: false as const, step: j }
  const at = Math.min(k, straight)
  const stage = Math.min(Math.floor(at / perTurn), path.length - 2)
  const offset = at - stage * perTurn
  return {
    assembly: true as const,
    step: path[stage] * perTurn + (path[stage + 1] - path[stage]) * offset,
  }
}
export function assembly(step: number, pitch = p) {
  const scale = pitch / p
  if (!(step >= 0 && step <= 7 * perTurn)) throw RangeError('assembly step')
  const stage = Math.min(states.length - 2, Math.floor(step / perTurn)),
    t = step / perTurn - stage
  const values = states[stage].map((v, i) => v + (states[stage + 1][i] - v) * t)
  const [cen, front, back, slimF, slimB] = values
  function half(f: number, s: number) {
    const turn = [cen / 2, -s, -f, s]
    return angles.map(({ w, j, end, start, nx, ny }) => {
      // Both turns must have the same centre. Keep the return-side
      // tangencies on the moving flap and feed the longer outer arc.
      if (j === 1) w = width[3] + (width[1] - width[3]) * s
      const lo = j === 3 ? start : end - w
      const t = turn[j] * PI,
        k = t / w
      return { lo: lo * scale, nx, ny, k: k / scale, w: w * scale, t }
    })
  }
  const plus = half(front, slimF),
    minus = half(back, slimB)
  function at(X: number, Y: number, z = 0): Base {
    let x = X,
      y = abs(Y)
    const a = Y >= 0 ? plus : minus
    for (let j = 3; j >= 0; j--) {
      const { lo, nx, ny, k, w, t } = a[j]
      // Pick the band in the original sheet, even if an outer
      // panel has already been swung back past a tangent.
      const h = X * nx + abs(Y) * ny - lo
      if (h <= 0 || !t) continue
      const v = x * nx + y * ny - lo
      const angle = h >= w ? t : k * h,
        tail = h >= w ? v - w : 0
      const d = sin(angle) * (1 / k - z) + cos(angle) * tail - v
      x += nx * d
      y += ny * d
      z = (2 * sin(angle / 2) ** 2) / k + z * cos(angle) + tail * sin(angle)
    }
    const b = bill * mm - x,
      c = hypot(1, m)
    return { a: (b * m - z) / c, b: (b + m * z) / c, z: Y >= 0 ? y : -y }
  }
  const strains = [...minus.slice(1).reverse(), ...plus].map(({ k }) => (abs(k) * gauge) / 2)
  return { at, plus, minus, values, strains }
}

// After reaching pi, reduce the width of the active bend at constant
// turn. Only the neutral curve is scaled. Wall thickness stays fixed.
export function pressing(step: number) {
  if (!(step >= 0 && step <= knots + pressSteps)) throw RangeError('press step')
  const t = Math.min(step / knots, 1)
  const scale = scaleMin ** (Math.max(0, step - knots) / pressSteps)
  const bend = drive(t)
  function map({ a, b, z }: Base) {
    const p = bend.map({ a, b: b / scale, z: z / scale })
    return { x: p.x, y: scale * p.y, z: scale * p.z }
  }
  return {
    map,
    scale,
    t,
    rise: spineHeight(t) * scale,
    curvature: (t * PI) / (report.width * scale),
  }
}

// On the two outer flats, let material continue to slide across b=0.
// The window does not touch the old returns or the registered footprint.
export const windowA = [2.45, 3.21, 3.36, 4.12] as const
export const windowB = 1.36
export const sampleA = 3.28
const full = drive(1)
export function feedB(a: number, b: number, sign: number, scale: number) {
  if (scale === 1 || abs(b) >= windowB || a <= windowA[0] || a >= windowA[3]) return b
  const weight = Math.min(
    1,
    (a - windowA[0]) / (windowA[1] - windowA[0]),
    (windowA[3] - a) / (windowA[3] - windowA[2]),
  )
  const z = sign * 3.5 * p
  const k = PI / (2 * windowB)
  const start = support / windowB
  const progress = Math.max(0, (1 / scale - start) / (1 / scaleMin - start))
  const delta = full.phi(b / scale) - PI / 2 - k * b
  const gain = sign > 0 ? 0.75 : 1
  return b - (0.5 * (1 - cos(PI * weight)) * progress * gain * z * delta) / (1 - z * k)
}

export function readLabel(
  data: Field,
  a: number,
  b: number,
  sign: number,
  t: number,
  scale: number,
) {
  const c = hypot(1, m)
  const v = feedB(a, b, sign, scale)
  return data.materialAt(
    { x: bill * mm - (m * a + v) / c, y: sign * ((a - m * v) / c - 3.5 * p - q[0][0]) },
    t,
  )
}
export function surfaceLine(data: Field, step: number, slip = true, eps = 1e-5) {
  const { t, curvature, scale } = pressing(step)
  const depth = 3.5 * p + gauge / 2
  function line(sign: number) {
    const label = (b: number) => readLabel(data, sampleA, b, sign, t, slip ? scale : 1)
    const v = label(-eps),
      w = label(eps)
    const rest = hypot(w.x - v.x, w.y - v.y) / (2 * eps)
    return (1 - sign * depth * curvature) / rest - 1
  }
  return { inside: line(1), outside: line(-1) }
}

// Isolate the first crossing of one specified strain signal. This is
// local to the active crease, not a test for damage or prior failures.
export function crossings(data: Field) {
  function locate(start: number, stop: number, read: (k: number) => number) {
    let lo = start,
      hi = stop
    if (!(read(lo) <= report.limit && read(hi) > report.limit))
      throw Error('unbracketed strain limit')
    for (let i = 0; i < 36; i++) {
      const k = (lo + hi) * 0.5
      if (read(k) > report.limit) hi = k
      else lo = k
    }
    return { at: hi, previous: Math.floor(lo), next: Math.ceil(hi) }
  }
  const center = locate(0, perTurn, (k) => assembly(k).strains[3])
  const lift = locate(3 * perTurn, 4 * perTurn, (k) => assembly(position(k).step).strains[5])
  const inside = locate(folded, folded + 1, (k) => -surfaceLine(data, k - straight).inside)
  return { center, lift, inside }
}
