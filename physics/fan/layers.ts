import type { Vector3 } from 'three'
import type { Step } from '../../src/physics/body.ts'
import type { Track } from '../../src/physics/path.ts'
import { bodyMotion } from '../../src/physics/body.ts'
import { follow } from '../../src/physics/path.ts'
import { layerTag } from '../body/layers.ts'

type V = { x: number; y: number; z: number; dx: number; dy: number; dz: number }
type Poly = number[]
const value = (q: Poly, t: number) => q.reduceRight((v, a) => v * t + a, 0)
function side(a: V, b: V): Poly {
  return [
    a.x * b.y - a.y * b.x,
    a.dx * b.y - a.dy * b.x + (a.x * b.dy - a.y * b.dx),
    a.dx * b.dy - a.dy * b.dx,
  ]
}
export function events([c, b, a]: Poly) {
  if (a === 0) return b === 0 ? [] : [-c / b]
  const d = b * b - 4 * a * c
  if (d < 0) return []
  const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(d))
  return q === 0 ? [0] : [q / a, c / q]
}
function product(a: Poly, b: Poly) {
  const c = Array(a.length + b.length - 1).fill(0)
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) c[i + j] += a[i] * b[j]
  return c
}
function sum(a: Poly, b: Poly) {
  return a.map((q, i) => q + b[i])
}
function choose(n: number, k: number) {
  let c = 1
  for (let i = 1; i <= k; i++) c *= (n - i + 1) / i
  return c
}
// Re-express a power polynomial on [l,r] in the Bernstein basis.
// A sign change OR a near-zero value leaves the ordering unresolved.
export function signOver(q: Poly, l: number, r: number, depth = 0): number {
  const n = q.length - 1
  const mono = q.map((_, i) => {
    let v = 0
    for (let k = i; k <= n; k++) v += q[k] * choose(k, i) * l ** (k - i)
    return v * (r - l) ** i
  })
  const coeff = mono.map((_, i) => {
    let s = 0
    for (let k = 0; k <= i; k++) s += (mono[k] * choose(i, k)) / choose(n, k)
    return s
  })
  const eps = 1e-12 * Math.max(1, ...q.map(Math.abs))
  if (Math.min(...coeff) > eps) return 1
  if (Math.max(...coeff) < -eps) return -1
  if (depth >= 12 || Math.abs(coeff[0]) <= eps || Math.abs(coeff[n]) <= eps) return 0
  const left = signOver(q, l, (l + r) / 2, depth + 1)
  return left && left === signOver(q, (l + r) / 2, r, depth + 1) ? left : 0
}

// Two triangles sharing an edge necessarily give equal heights on it.
// Off the edge their planes can only agree if their four vertices are
// coplanar. Factor out this known zero instead of moving the endpoints.
function distinct(a: number[], b: number[], p: Vector3[], q: Vector3[], l: number, r: number) {
  const ids = [...new Set([...a, ...b])]
  if (ids.length !== 4) return false
  const [i, ...others] = ids
  const rel = others.map((j) => {
    const v = p[j].clone().sub(p[i]),
      d = q[j].clone().sub(q[i]).sub(v)
    return { ...v, dx: d.x, dy: d.y, dz: d.z }
  })
  const volume = rel
    .map((v, j) => product(side(rel[(j + 1) % 3], rel[(j + 2) % 3]), [v.z, v.dz]))
    .reduce(sum)
  return signOver(volume, l, r) !== 0
}

type Hit = { l: number; r: number; dir: number; tag: number; num: Poly; den: Poly; id: number }
function spans(vertices: V[], hits: Hit[], id: number, tag: (i: number) => number) {
  const [a, b, c] = vertices
  const sides = [side(b, c), side(c, a), side(a, b)]
  const ts = [
    0,
    ...sides
      .flatMap(events)
      .filter((t) => t > 0 && t < 1)
      .sort((a, b) => a - b),
    1,
  ]
  let built: Pick<Hit, 'tag' | 'num' | 'den'> | undefined
  for (let i = 1; i < ts.length; i++) {
    const l = ts[i - 1],
      r = ts[i]
    if (!(l < r)) continue
    const mid = (l + r) / 2
    const vals = sides.map((q) => value(q, mid))
    if (Math.min(...vals) < 0 && Math.max(...vals) > 0) continue
    if (vals.includes(0)) throw Error('non-isolated edge alignment')
    if (!built) {
      const den = sides.reduce(sum)
      const num = sides.map((q, j) => product(q, [vertices[j].z, vertices[j].dz])).reduce(sum)
      built = { tag: tag(id), den, num }
    }
    hits.push({ ...built, id, l, r, dir: Math.sign(vals[0]) })
  }
}

export type Observe = (
  line: number,
  l: number,
  r: number,
  hits: ReadonlyArray<Pick<Hit, 'id' | 'dir'>>,
) => void
export function compareLayers(step: Step, track: Track, solid = false, observe?: Observe) {
  const sheet = track.frame(track.pivot)
  const tag = solid ? () => 0 : layerTag(sheet)
  const mesh = solid ? bodyMotion(sheet, sheet).skin : sheet.faces
  function position(k: number) {
    const { x, d } = track.frame(k)
    return solid
      ? [...x.map((v, i) => v.clone().add(d[i])), ...x.map((v, i) => v.clone().sub(d[i]))]
      : x
  }
  const order = step === 9 ? [1, -1] : [1, 2, -2, -1]
  const path = (k: number) => follow(track, step, k / (track.count - 1))
  let windows = 0,
    compared = 0,
    wrong = 0,
    unknown = 0,
    missed = 0,
    changes = 0,
    coverage = 0
  const center: { t: number; tags: number[]; faces: number[] }[] = []
  let best = 0
  let witness: {
    width: number
    t: number
    x: number
    y: number
    before: number[]
    between: number[]
    after: number[]
  } | null = null
  let unresolved: { t: number; x: number; y: number; ids: number[] } | null = null
  for (let k = 0; k < track.count - 1; k++) {
    const p = position(k),
      q = position(k + 1)
    const [sx, sy] = path(k),
      [ex, ey] = path(k + 1)
    const byRay = Array.from({ length: 441 }, () => [] as Hit[])
    for (const [id, f] of mesh.entries()) {
      const min = (a: 'x' | 'y', start: number, end: number) =>
        Math.min(...f.flatMap((i) => [p[i][a] - start, q[i][a] - end]))
      const max = (a: 'x' | 'y', start: number, end: number) =>
        Math.max(...f.flatMap((i) => [p[i][a] - start, q[i][a] - end]))
      const xmin = Math.max(-10, Math.ceil(min('x', sx, ex) * 10 - 1e-9))
      const xmax = Math.min(10, Math.floor(max('x', sx, ex) * 10 + 1e-9))
      if (xmin > xmax) continue
      const ymin = Math.max(-10, Math.ceil(min('y', sy, ey) * 10 - 1e-9))
      const ymax = Math.min(10, Math.floor(max('y', sy, ey) * 10 + 1e-9))
      if (ymin > ymax) continue
      for (let i = xmin; i <= xmax; i++)
        for (let j = ymin; j <= ymax; j++) {
          const relative = (a: Vector3, b: Vector3) => ({
            x: a.x - sx - i / 10,
            y: a.y - sy - j / 10,
            z: a.z,
            dx: b.x - a.x - (ex - sx),
            dy: b.y - a.y - (ey - sy),
            dz: b.z - a.z,
          })
          spans(
            f.map((v) => relative(p[v], q[v])),
            byRay[(10 + i) * 21 + 10 + j],
            id,
            tag,
          )
        }
    }
    for (const [line, hits] of byRay.entries()) {
      const x = (Math.floor(line / 21) - 10) / 10,
        y = ((line % 21) - 10) / 10
      const cuts = [...new Set([0, 1, ...hits.flatMap((h) => [h.l, h.r])])].sort((a, b) => a - b)
      const states: {
        key: string
        l: number
        r: number
        t: number
        tags: number[]
        faces: number[]
      }[] = []
      for (let i = 1; i < cuts.length; i++) {
        const l = cuts[i - 1],
          r = cuts[i],
          t = (l + r) / 2
        const active = hits.filter((h) => h.l <= l && h.r >= r)
        const z = (h: Hit) => value(h.num, t) / value(h.den, t)
        active.sort((a, b) => z(b) - z(a))
        windows++
        if (active.length > 1) coverage++
        for (let j = 1; j < active.length; j++) {
          const a = active[j - 1],
            b = active[j]
          const diff = sum(
            product(a.num, b.den),
            product(b.num, a.den).map((v) => -v),
          )
          if (
            signOver(diff, l, r) * a.dir * b.dir !== 1 &&
            !distinct(mesh[a.id], mesh[b.id], p, q, l, r)
          ) {
            unknown++
            unresolved ??= { t: k + t, x, y, ids: [a.id, b.id] }
          }
          compared++
        }
        observe?.(line, k + l, k + r, active)
        const tags = active.map((h) => h.tag),
          faces = active.map((h) => h.dir)
        const ids = tags.map((tag) => order.indexOf(tag))
        if (
          solid
            ? faces.length % 2 || faces.some((d, j) => d !== (j % 2 ? -1 : 1))
            : ids.some((id, i) => id < 0 || (i > 0 && id < ids[i - 1]))
        )
          wrong++
        const last = states.at(-1)
        const key = tags.join() + '|' + faces.join()
        if (!last || last.key !== key)
          states.push({ key, l: k + l, r: k + r, t: k + t, tags, faces })
        else last.r = k + r
        if (
          line === 220 &&
          (!center.length ||
            center.at(-1)!.tags.join() !== tags.join() ||
            center.at(-1)!.faces.join() !== faces.join())
        )
          center.push({ t: k + l, tags, faces })
      }
      changes += states.length - 1
      const hidden = states
        .filter((s) => s.key !== states[0].key && s.key !== states.at(-1)!.key)
        .sort((a, b) => b.r - b.l - (a.r - a.l))[0]
      if (hidden) {
        missed++
        if (hidden.r - hidden.l > best) {
          best = hidden.r - hidden.l
          witness = {
            width: best,
            t: (hidden.r + hidden.l) / 2,
            x,
            y,
            before: states[0].tags,
            between: hidden.tags,
            after: states.at(-1)!.tags,
          }
        }
      }
    }
  }
  return {
    step,
    intervals: track.count - 1,
    windows,
    coverage,
    compared,
    wrong,
    unknown,
    unresolved,
    changes,
    missed,
    witness,
    center,
  }
}
