import { Vector3, Triangle } from 'three'
import { simulate } from '../../src/models/crane/fold.ts'
import { triangles, beakSide } from '../../src/models/crane/pattern.ts'
import { layerOffset } from '../../src/models/crane/layers.ts'
import { parentTriangle } from '../body/layers.ts'
import type { Step } from '../../src/physics/body.ts'
import { follow, type Track } from '../../src/physics/path.ts'
import type { Observe } from './layers.ts'

// Name regions by the creases already formed in the tutorial. Ignore
// triangulation and creases that will be folded only in later steps.
export function region(i: number, step: Step) {
  const f = triangles[i].face
  const tip =
    step === 17 && f.s < 0 && f.facet >= 3 && f.points.some((n) => beakSide(n.local) > 1e-8)
  return (
    (f.s > 0 ? 'R' : 'L') +
    (f.f > 0 ? 'F' : 'B') +
    f.facet +
    (step === 17 && f.turned ? '*' : '') +
    (tip ? 'T' : '')
  )
}

// Read the reference stack at an interior point of the flat overlap.
// Use the same signed contact ranks as the zero-gauge tutorial. They
// are never used to order hits in the solid.
export function reference(step: Step) {
  const pos = simulate(step, true)
  const probe = step === 9 ? new Vector3(-7.1, 23.8, 0) : new Vector3(-38.198, 63.158, 0)
  const hits = triangles.flatMap(({ ids }, i) => {
    const [a, b, c] = ids.map((j) => pos[j].clone().setZ(0))
    const w = Triangle.getBarycoord(probe, a, b, c, new Vector3())
    if (!w || Math.min(...w.toArray()) < 0) return []
    if (Math.min(...w.toArray()) < 1e-8) throw Error('reference on edge')
    const sign = Math.sign(b.sub(a).cross(c.sub(a)).z)
    return [
      {
        id: region(i, step),
        sign,
        rank: sign * layerOffset(i, step),
        z: w.dot(new Vector3(...ids.map((j) => pos[j].z))),
      },
    ]
  })
  hits.sort((a, b) => b.rank - a.rank)
  if (
    hits.length !== (step === 9 ? 6 : 16) ||
    new Set(hits.map((h) => h.id)).size !== hits.length ||
    new Set(hits.map((h) => h.rank)).size !== hits.length ||
    hits.some((h) => Math.abs(h.z - hits[0].z) > 1e-7)
  )
    throw Error('ambiguous reference stack')
  return {
    probe: probe.toArray().slice(0, 2),
    ids: hits.map((h) => h.id),
    signs: hits.map((h) => h.sign),
  }
}

type Row = { ids: number[]; faces: number[] }
export function classify({ ids, faces }: Row, signs: number[]) {
  if (ids.length !== faces.length || ids.some((i) => i < 0 || i >= signs.length))
    throw Error('unclassified layer')
  const reversed = ids.some((v, i) => i > 0 && v < ids[i - 1])
  const repeated = ids.length !== new Set(ids).size
  const opposed = ids.some((v, i) => faces[i] !== signs[v])
  return {
    reversed,
    repeated,
    opposed,
    complete: !reversed && !repeated && !opposed && ids.length === signs.length,
  }
}

const shift = (line: number) => [(Math.floor(line / 21) - 10) / 10, ((line % 21) - 10) / 10]

export function identity(step: Step, track: Track) {
  const ref = reference(step)
  const parent = parentTriangle(track.frame(track.pivot))
  const rank = (id: number) => ref.ids.indexOf(region(parent(id), step))
  const last: Row[] = []
  const trace: (Row & { l: number; r: number })[] = []
  let windows = 0,
    reversed = 0,
    repeated = 0,
    opposed = 0,
    unknown = 0
  const observe: Observe = (line, l, r, hits) => {
    const ids = hits.map((h) => rank(h.id))
    const faces = hits.map((h) => h.dir)
    last[line] = { ids, faces }
    windows++
    if (ids.includes(-1)) unknown++
    else {
      const state = classify(last[line], ref.signs)
      if (state.reversed) reversed++
      if (state.repeated) repeated++
      if (state.opposed) opposed++
    }
    if (line === 220) {
      const old = trace.at(-1)
      if (old && old.ids.join() === ids.join() && old.faces.join() === faces.join()) old.r = r
      else trace.push({ l, r, ids, faces })
    }
  }
  // Recompute at the exact last frame with a second intersection method.
  // Barycentric coordinates also let the viewer locate both sides of a curl.
  function terminal() {
    const at = track.frame(track.count - 1)
    const [cx, cy] = follow(track, step, 1)
    const flat = at.x.map((v) => v.clone().setZ(0))
    const candidates = at.faces.flatMap((f, id) => {
      const [a, b, c] = f.map((i) => flat[i])
      if (
        Math.max(a.x, b.x, c.x) < cx - 1 ||
        Math.min(a.x, b.x, c.x) > cx + 1 ||
        Math.max(a.y, b.y, c.y) < cy - 1 ||
        Math.min(a.y, b.y, c.y) > cy + 1
      )
        return []
      const sign = Math.sign(b.clone().sub(a).cross(c.clone().sub(a)).z)
      return [{ id, f, a, b, c, sign }]
    })
    let complete = 0,
      doubles = 0,
      flips = 0,
      inversions = 0
    const rows = Array.from({ length: 441 }, (_, line) => {
      const [x, y] = shift(line)
      const pos = new Vector3(cx + x, cy + y)
      const hits = candidates
        .flatMap(({ id, f, a, b, c, sign }) => {
          const w = Triangle.getBarycoord(pos, a, b, c, new Vector3())
          if (!w || Math.min(...w.toArray()) < 0) return []
          if (Math.min(...w.toArray()) < 1e-10) throw Error('end ray hits seam')
          const u = new Vector3(),
            point = new Vector3()
          f.forEach((j, k) => {
            u.addScaledVector(at.u[j], w.getComponent(k))
            point.addScaledVector(at.x[j], w.getComponent(k))
          })
          return [{ id: rank(id), sign, z: point.z, uv: u.toArray().slice(0, 2) }]
        })
        .sort((a, b) => b.z - a.z)
      const ids = hits.map((h) => h.id),
        faces = hits.map((h) => h.sign)
      if (ids.join() !== last[line].ids.join() || faces.join() !== last[line].faces.join())
        throw Error('endpoint mismatch')
      const state = classify({ ids, faces }, ref.signs)
      if (state.repeated) doubles++
      if (state.opposed) flips++
      if (state.reversed) inversions++
      if (state.complete) complete++
      return { x, y, hits }
    })
    const example =
      rows
        .filter((r) =>
          r.hits.some((v, j) => j && v.id === r.hits[j - 1].id && v.sign !== r.hits[j - 1].sign),
        )
        .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0] ?? null
    return { complete, doubles, flips, inversions, center: rows[220], example }
  }
  return {
    observe,
    report: () => ({ ref, windows, reversed, repeated, opposed, unknown, trace, end: terminal() }),
  }
}
