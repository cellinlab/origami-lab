import { arcs } from './laminate.ts'
import { h } from './warpLaw.ts'
import { seatIndex, materialShift } from './seat.ts'
import { fieldAt, sourceAt, type Stage, type Point } from './warp.ts'
import nets from './stackSeat.json' with { type: 'json' }
const { abs, sin, cos, asin, PI, hypot, atan2 } = Math

export const plies = 15
// Keep the material parameter fixed across refinements. A three-layer
// discretisation has an antisymmetric transfer length of 0.9 mm.
const L = 0.9
export const coupling = ((2 * h) / (3 * L)) ** 2
export function stack(stage: Stage, Np = plies, capacity = 8) {
  if (!(capacity > 0) || !Number.isInteger(Np) || Np < 3 || Np > plies || Np % 2 === 0)
    throw RangeError('odd thickness grid required')
  const spans = arcs(stage)
  // Free outer surfaces give the path-graph Laplacian. The depth
  // coordinate is antisymmetric, so only odd cosine modes are forced.
  const mid = (Np - 1) / 2
  const modes = Array.from({ length: mid }, (_, m) => {
    const p = ((2 * m + 1) * PI) / Np
    const lambda = (3 * L) / (2 * Np * sin(p / 2))
    const c = Array.from({ length: Np }, (_, i) => cos(p * (i + 0.5)))
    const z = (c.reduce((a, v, i) => a + (v * (i - mid) * 2 * h) / Np, 0) * 2) / Np
    return { lambda, w: c.map((v, i) => (i === mid ? 0 : v * z)) }
  })
  // On a ring of length D each mode solves -u''+u/lambda²=k'.
  // u'+k is a screened average of k with reflecting ends. The
  // reflected kernel is symmetric decreasing on the doubled circle.
  // A block of the largest allowed curvature at its peak bounds the
  // contribution of either sign. At r>=3 each curved span is no
  // longer than at r=3, the smallest D. See specs/STACK.md.
  const D = (3 * PI) / 2,
    M = 1 / 0.06
  const edges = spans.map((s) => s.offset + asin(s.delta / 3))
  let positive = 0,
    negative = 0
  for (let j = 1; j < edges.length; j++) {
    const angle = edges[j] - edges[j - 1],
      k = spans[j].k
    if (!(angle > 0) || abs(k) > M + 1e-12 || (k && spans[j].offset !== spans[j - 1].offset))
      throw Error('invalid crease geometry')
    if (k > 0) positive += 3 * angle * k
    else negative -= 3 * angle * k
  }
  const block = Math.max(positive, negative) / M
  const bound = Math.max(
    ...Array.from({ length: Np }, (_, i) =>
      modes.reduce(
        (sum, { lambda, w }) =>
          sum + abs(w[i]) * M * (2 - Math.sinh((D - block) / lambda) / Math.sinh(D / lambda)),
        0,
      ),
    ),
  )
  if (!(bound < 1)) throw Error('unresolved angular orientation')
  const nodes = spans.length
  const sinh = (x: number) => Math.sinh(x)
  function ring(r: number) {
    const x = spans.map((a) => a.offset + asin(a.delta / r)),
      ks = spans.map((a) => a.k)
    const d = x.map((v, i) => (i ? (v - x[i - 1]) * r : 0))
    // Eliminate the interior of each constant-curvature interval
    // analytically. Match displacement and axial force at each joint.
    const profiles = modes.map(({ lambda, w }) => {
      const a = new Float64Array(nodes),
        b = new Float64Array(nodes),
        f = new Float64Array(nodes)
      for (let j = 1; j < nodes; j++) {
        if (!(d[j] > 0)) throw Error('overlap')
        const z = d[j] / lambda
        const t = 1 / (lambda * Math.tanh(z))
        b[j - 1] += t
        b[j] += t
        a[j] = -1 / (lambda * sinh(z))
        f[j - 1] += ks[j]
        f[j] -= ks[j]
      }
      f[0] = f[nodes - 1] = 0
      for (let j = 2; j < nodes - 1; j++) {
        const m = a[j] / b[j - 1]
        b[j] -= m * a[j]
        f[j] -= m * f[j - 1]
      }
      for (let j = nodes - 2; j >= 1; j--) f[j] = (f[j] - a[j + 1] * f[j + 1]) / b[j]
      return { w, lambda, f, a }
    })
    const knot = (j: number, l: number) => profiles.reduce((u, p) => u + p.w[l + mid] * p.f[j], 0)
    function at(j: number, l: number, s: number) {
      let u = 0,
        v = 0
      for (const { lambda: w, w: k, f, a } of profiles) {
        const x = s / w,
          y = (d[j] - s) / w
        const q = -a[j] * k[l + mid]
        u += w * q * (f[j - 1] * sinh(y) + f[j] * sinh(x))
        v += q * (-f[j - 1] * Math.cosh(y) + f[j] * Math.cosh(x))
      }
      return [u, v]
    }
    return { x, ks, d, knot, at }
  }
  // The renderer and sampling code frequently revisit exact radii.
  const cache = new Map<number, ReturnType<typeof ring>>()
  function section(r: number) {
    let v = cache.get(r)
    if (!v) {
      if (cache.size >= capacity) cache.delete(cache.keys().next().value!)
      v = ring(r)
      cache.set(r, v)
    }
    return v
  }
  function relocate(p: Point, l: number, inv = false) {
    if (!l) return p
    const { x, y } = p,
      r = hypot(x, y),
      t = atan2(y, x)
    if (!Number.isInteger(l) || abs(l) > mid || !(r >= 2.999 && r <= 63.001))
      throw RangeError('outside corner')
    const a = section(r)
    let j = 1
    while (j + 1 < a.x.length && a.x[j] + (inv ? 0 : a.knot(j, l) / r) < t) j++
    const s = (t - a.x[j - 1]) * r
    let delta = 0
    if (inv) delta = a.at(j, l, s)[0]
    else {
      const b = a.knot(j - 1, l),
        e = a.knot(j, l),
        d = a.d[j]
      let v = (d * (s - b)) / (d + e - b)
      let lo = 0,
        hi = d
      for (let i = 0; i < 48; i++) {
        const [u, du] = a.at(j, l, v)
        const err = (v + u - s) / (1 + du)
        if (!(1 + du > 0)) throw Error('inverted chart')
        if (abs(err) < 1e-12) {
          v -= err
          break
        }
        if (err > 0) hi = v
        else lo = v
        v = v - err > lo && v - err < hi ? v - err : (lo + hi) / 2
        if (i === 47) throw Error('inverse')
      }
      delta = v - s
    }
    return { x: r * cos(t + delta / r), y: r * sin(t + delta / r), z: p.z }
  }
  return { ring: section, relocate, mid, Np, bound }
}
export function resolved(s: Stage, ply?: number, c = stack(s)): Stage {
  if (c.Np !== plies) throw RangeError('unfitted thickness grid')
  const seat = s.seat?.shift
    ? { ...s.seat, shift: materialShift('full', seatIndex(s.frame), true, nets) }
    : s.seat
  return {
    ...s,
    seat,
    laminate: (p, inv) =>
      c.relocate(
        p,
        ply ?? Math.max(-c.mid, Math.min(c.mid, Math.round((p.z * c.Np) / (2 * h)))),
        inv,
      ),
  }
}

// Stored locations use the undeformed angular chart. Return the
// Lagrangian coordinates as well as the mapped point for inspection.
export function locate(s: Stage, site: number[], c = stack(s)) {
  if (!site.length) return
  const [r, j, t, l, side] = site
  const { x } = c.ring(r)
  const theta = x[j - 1] + t * (x[j] - x[j - 1])
  const p = { x: r * cos(theta), y: r * sin(theta), z: ((2 * l + side) * h) / plies }
  const a = resolved(s, l, c)
  const mark = sourceAt(a, p, true)
  const world = fieldAt(a)(mark)
  return { world, mark, l, side, r, j }
}
