import { readFileSync, writeFileSync } from 'node:fs'
import { load } from './files.ts'
import { distortion, type Step } from '../../src/physics/body.ts'
import { incircle, side, shape, normal, type Plan, refine } from '../../src/physics/round.ts'
import type { Track } from '../../src/physics/path.ts'
function design(step: Step) {
  const track = load(step)
  const base = track.frame(track.pivot)
  const { faces, u, count } = base
  const pairs = new Map<number, number>()
  const edges = []
  for (const [a, f] of faces.entries())
    for (let o = 0; o < 3; o++) {
      const i = f[o],
        j = f[(o + 1) % 3],
        k = f[(o + 2) % 3]
      const b = pairs.get(j * count + i)
      if (b === undefined) {
        pairs.set(i * count + j, a)
        continue
      }
      const l = faces[b].find((n) => !f.includes(n))!
      const capacity = Math.min(
        0.72 * side(i, j, k, u).limit,
        0.72 * side(i, j, l, u).limit,
        0.12 * u[i].distanceTo(u[j]),
      )
      if (capacity >= 0.12) edges.push({ a, b, capacity, peak: 0 })
    }
  for (let k = 0; k < track.count; k++) {
    const { x } = track.frame(k)
    const ns = faces.map((f) => normal(f, x))
    for (const e of edges) e.peak = Math.max(e.peak, ns[e.a].angleTo(ns[e.b]))
  }
  const reserved = new Set<number>()
  const bends: Plan['bends'] = []
  for (const { a, b, peak, capacity } of edges.sort((a, b) => b.peak - a.peak)) {
    if (peak < Math.PI / 45 || peak > Math.PI / 9 || reserved.has(a) || reserved.has(b)) continue
    const width = Math.max(0.12, Math.ceil(1.9 * Math.tan(peak / 2) * 1000) / 1000)
    if (width > capacity) continue
    reserved.add(a)
    reserved.add(b)
    bends.push([a, b, width])
  }
  function screen(track: Track, plan: Plan) {
    const base = track.frame(track.pivot)
    const { apply, patches } = shape(base, plan)
    const bad = new Set<number>()
    for (let k = 0; k < track.count; k++) {
      const { x, d, u } = apply(track.frame(k))
      const p = x.map((v, i) => v.clone().add(d[i])).concat(x.map((v, i) => v.clone().sub(d[i])))
      for (const [idx, { tris }] of patches.entries()) {
        if (bad.has(idx)) continue
        for (const f of tris) {
          const n = normal(f, x)
          if (
            f.some((i) => d[i].dot(n) < 0.0355) ||
            distortion(x, u, f, 0) > 0.018 ||
            distortion(p, u, f, 0) > 0.48 ||
            distortion(p, u, f, x.length) > 0.48
          ) {
            bad.add(idx)
            break
          }
        }
      }
    }
    return bad
  }
  const drops = screen(track, { inset: [], bends })
  const keep = bends.filter((_, i) => !drops.has(i))
  const curved = refine(track, { bends: keep, inset: [] })
  const grid = curved.frame(track.pivot)
  const shift = grid.faces.map(() => 0)
  const ratio = grid.faces.map(() => 0)
  for (let k = 0; k < curved.count; k++) {
    const { x, d } = curved.frame(k)
    for (const [i, f] of grid.faces.entries()) {
      const v = normal(f, x).multiplyScalar(0.0355)
      for (const m of f) {
        shift[i] = Math.max(shift[i], d[m].distanceTo(v))
        ratio[i] = Math.max(ratio[i], d[m].length() / 0.0355)
      }
    }
  }
  const inset: Plan['inset'] = []
  for (const [i, f] of grid.faces.entries()) {
    if ((i >= curved.first && (i - curved.first) % 16 >= 4) || ratio[i] > 2.85) continue
    const width = Math.max(0.05, Math.ceil(shift[i] * 4 * 1000) / 1000)
    if (incircle(f, grid.u).radius > width * 1.5) inset.push([i, width])
  }
  const reject = screen(curved, { inset, bends: [] })
  const plan = { bends: keep, inset: inset.filter((_, i) => !reject.has(i)) }
  console.log(step, bends.length, keep.length, inset.length, plan.inset.length)
  return plan
}
const plans = { 9: design(9), 17: design(17) }
const path = 'src/physics/patches.json'
const data = JSON.stringify(plans) + '\n'
if (process.argv.includes('--record')) writeFileSync(path, data)
else if (readFileSync(path, 'utf8') !== data) throw Error('changed patch plan')
