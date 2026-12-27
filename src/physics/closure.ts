import { Vector3 } from 'three'
import rejectedEdges from './rejectedEdges.json' with { type: 'json' }
import rays from './closureRays.json' with { type: 'json' }
import feed from './infeedRays.json' with { type: 'json' }
import pressed from './squeeze.json' with { type: 'json' }
import settled from './settle.json' with { type: 'json' }
import nested from './nest.json' with { type: 'json' }
import recover from './recoverRays.json' with { type: 'json' }
import nest from './nestRays.json' with { type: 'json' }
import settle from './settleRays.json' with { type: 'json' }
import squeeze from './squeezeRays.json' with { type: 'json' }
import approach from './reach.json' with { type: 'json' }
import reach from './reachRays.json' with { type: 'json' }
import turn from './turn.json' with { type: 'json' }
import bounds from './turnRays.json' with { type: 'json' }
import prior from './infeed.json' with { type: 'json' }
import previous from './closure.json' with { type: 'json' }
import { fiducials } from './petal.ts'
import { kamiGauge, type decodeKami } from './kami.ts'
import { chartPose } from './square.ts'

export type Kami = ReturnType<typeof decodeKami>
const m = 115,
  stride = (3 * m * (m + 1)) / 2,
  scale = 2 ** 22
export const crossY = rays.y
export const stations = rays.bands.map((b) => b.x)
export const hubY = 75 / Math.SQRT2

// The first encoded net is a seam check and is never replayed twice.
export function closureNets(base: Pick<Kami, 'count' | 'poles'>, bytes: ArrayBuffer) {
  if (bytes.byteLength < 16 || bytes.byteLength % 4) throw Error('invalid closure data')
  const [tag, start, n, size] = new Uint32Array(bytes, 0, 4)
  if (
    tag !== 0x31534c43 ||
    start !== base.count ||
    !n ||
    n > 100 ||
    size !== stride ||
    bytes.byteLength !== 16 + 4 * (1 + n) * size
  )
    throw Error('closure dimensions')
  const previous = base.poles(start),
    added: Float64Array<ArrayBuffer>[] = []
  for (let k = 0; k <= n; k++) {
    const net = added.at(-1) ?? previous
    const values = new Int32Array(bytes, 16 + 4 * k * size, size)
    const next = new Float64Array(net.length)
    let p = 0
    for (let i = 0; i < m; i++)
      for (let j = i; j < m; j++)
        for (let d = 0; d < 3; d++) {
          const u = 3 * (i * m + j) + d,
            v = 3 * (j * m + i) + d
          const delta = values[p++] / scale
          const value = k ? net[u] + delta : delta
          if (!k && value !== net[u]) throw Error('wrong closure seam')
          if (
            (k && Math.abs(delta) > 5) ||
            Math.abs(value) > 250 ||
            (i === j && d === 0 && value !== 0)
          )
            throw Error('invalid closure displacement')
          next[u] = value
          next[v] = d === 0 ? -value : value
        }
    if (k) added.push(next)
  }
  return added
}

export function extendKami(base: Kami, bytes: ArrayBuffer): Kami {
  const added = closureNets(base, bytes)
  const start = base.count,
    n = added.length
  const count = start + n,
    last = base.labels[start]
  const labels = base.labels.concat(added.map((_, i) => last + i + 1))
  const index = base.index.concat(added.map((_, i) => start + i + 1))
  function tick(label: number) {
    if (!(label >= 0 && label <= last + n)) throw RangeError('closure time')
    return label <= last ? base.tick(label) : start + (label - last)
  }
  function poles(k: number) {
    if (!Number.isInteger(k) || k < 0 || k > count) throw RangeError('closure knot')
    return k <= start ? base.poles(k) : added[k - start - 1].slice()
  }
  function at(q: number) {
    if (!(q >= 0 && q <= 1)) throw RangeError('closure position')
    const raw = q * count,
      r = Math.round(raw),
      k = Math.abs(raw - r) < 1e-11 ? r : raw
    if (k <= start) return base.at(k / start)
    const i = Math.floor(k),
      a = poles(i)
    if (k !== i) {
      const b = poles(i + 1)
      for (let j = 0; j < a.length; j++) a[j] += (k - i) * (b[j] - a[j])
    }
    return chartPose(a, 112, 0, i, kamiGauge)
  }
  function points(k: number) {
    const state = at(k / count)
    return fiducials.map((u) => state.frame(u).center)
  }
  return { ...base, count, tick, labels, index, poles, at, points }
}

export function residual(path: Kami, k: number) {
  const [tip, neck, , back, side, hub] = path.points(k)
  const original = path.points(0)
  return {
    tip: tip.distanceTo(new Vector3(0, 150 - hubY, 0)),
    hub: hub.distanceTo(new Vector3(0, hubY, 0)),
    side: Math.abs(side.x),
    neck: neck.distanceTo(original[1]),
    back: back.distanceTo(original[3]),
  }
}

// Sample the actual linear mesh motion. The offline AABB pass supplies
// every possible triangle, including the two triangles on each rim cell.
function sample(path: Kami, k: number, first: number) {
  if (!(k >= first && k <= path.count)) throw RangeError('outside layer scan')
  const m = 225,
    cache = new Map<number, Vector3>()
  const start = path.at(Math.floor(k) / path.count)
  const end = k % 1 ? path.at(Math.ceil(k) / path.count) : start
  function point(id: number) {
    const prior = cache.get(id)
    if (prior) return prior
    const i = id % m,
      j = Math.floor((id % (m * m)) / m),
      s = 150 / 224
    const u = new Vector3(
      ((i - j) * s) / Math.SQRT2,
      ((i + j) * s - 150) / Math.SQRT2,
      id < m * m ? kamiGauge / 2 : -kamiGauge / 2,
    )
    const p = start.map(u)
    if (end !== start) p.lerp(end.map(u), k % 1)
    cache.set(id, p)
    return p
  }
  return point
}

// Distance between the two supporting lines with the starting orientation.
// Identical edge ordering is used by physics/petal/edge_pair.py.
export function diagonal(path: Kami, k: number) {
  const first = nested.count + 13
  if (k < first || k > first + 6) throw RangeError('outside correction')
  const j = Math.floor(k) - first
  const point = sample(path, k, first)
  function separation([a, b, c, d]: Vector3[]) {
    const n = b.clone().sub(a).cross(d.clone().sub(c)).normalize()
    return c.clone().sub(a).dot(n) * 1000
  }
  const original = rejectedEdges[j].map((p, i) =>
    new Vector3(...p).lerp(new Vector3(...rejectedEdges[Math.min(6, j + 1)][i]), k % 1),
  )
  return {
    rejected: separation(original),
    current: separation([90725, 90949, 92653, 92877].map(point)),
  }
}

// Interpolate the original chart at the actual ray hit. A triangle may
// straddle a sector boundary, and one sector may occur more than once.
function material(i: number, j: number, k: number, r: number, s: number, t: number) {
  const a = ((r * (i % 225) + s * (j % 225) + t * (k % 225)) * 150) / 224
  const row = (id: number) => Math.floor((id % 50625) / 225)
  const b = ((r * row(i) + s * row(j) + t * row(k)) * 150) / 224
  if (a >= b || b <= 75) throw Error('unclassified material')
  const skin = Math.floor(i / 50625)
  if ([j, k].some((v) => Math.floor(v / 50625) !== skin)) {
    if (i % 225 || j % 225 || k % 225) throw Error('unexpected cut edge')
    return 12
  }
  const group = a > 75 ? 4 : a + b > 150 ? 3 : a < (150 - b) * (Math.SQRT2 - 1) ? 1 : 2
  return 10 * group + skin
}

export function columns(path: Kami, k: number, first: number) {
  const point = sample(path, k, first)
  return scanColumns(point, k)
}

export function scanColumns(
  point: (id: number) => Vector3,
  k: number,
  bands?: { x: number; faces: number[][] }[],
) {
  const scan =
    k > nested.count
      ? recover
      : k > settled.count
        ? nest
        : k > pressed.count
          ? settle
          : k > approach.count
            ? squeeze
            : k > turn.count
              ? reach
              : k > prior.count
                ? bounds
                : k > previous.count
                  ? feed
                  : rays
  return (bands ?? scan.bands).map(({ x, faces }) => {
    const hits: { label: number; z: number }[] = []
    for (const [i, j, h, label] of faces) {
      const a = point(i),
        b = point(j),
        c = point(h)
      const cross = (u: Vector3, v: Vector3) =>
        (u.x + x) * (v.y - crossY) - (v.x + x) * (u.y - crossY)
      const r = cross(b, c),
        s = cross(c, a),
        t = cross(a, b),
        sum = r + s + t
      if (Math.abs(sum) < 1e-14 || Math.min(r / sum, s / sum, t / sum) < -1e-9) continue
      const z = (a.z * r + b.z * s + c.z * t) / sum
      // Both triangles can own a point on their shared edge.
      if (hits.some((p) => Math.abs(p.z - z) < 1e-9)) continue
      hits.push({ label: label ?? material(i, j, h, r / sum, s / sum, t / sum), z })
    }
    const ordered = hits.sort((a, b) => b.z - a.z)
    const passes: number[] = []
    const rim = hits.some((h) => h.label === 12)
    const tangent = ordered.length % 2 !== 0
    if (!tangent)
      for (let i = 0; i < ordered.length; i += 2) {
        const u = ordered[i].label,
          v = ordered[i + 1].label
        const id = Math.floor(u / 10)
        // Negative codes distinguish the rim, a grazing return, and a
        // crossing that enters and exits through different sectors.
        passes.push(u === 12 || v === 12 ? -1 : u === v ? -2 : Math.floor(v / 10) !== id ? -3 : id)
      }
    const layers = [1, 2, 3, 4].map((id) => passes.includes(id))
    // Air lengths along this one ray. Even four complete regions can be far apart.
    const gaps =
      !tangent && passes.join() === '1,2,3,4'
        ? [1, 3, 5].map((i) => ordered[i].z - ordered[i + 1].z)
        : []
    return {
      x,
      hits: ordered,
      gaps,
      rim,
      tangent,
      passes,
      layers,
      count: layers.filter(Boolean).length,
    }
  })
}

// Left half of the x-z section at crossY. Both skins and the cut rim are
// intersected at their swept positions, with no artificial layer offsets.
export function section(path: Kami, k: number) {
  const point = sample(path, k, previous.count - previous.spans)
  const contours: number[][] = []
  const edge: number[][] = []
  let bend = Infinity
  for (const face of k > nested.count
    ? recover.section
    : k > settled.count
      ? nest.section
      : k > pressed.count
        ? settle.section
        : k > approach.count
          ? squeeze.section
          : k > turn.count
            ? reach.section
            : bounds.section) {
    const segment: number[] = []
    for (let i = 0; i < 3; i++) {
      const u = face[i],
        v = face[(i + 1) % 3]
      const a = point(u),
        b = point(v)
      if (a.y > crossY === b.y > crossY) continue
      const t = (crossY - a.y) / (b.y - a.y)
      const x = a.x + t * (b.x - a.x),
        z = a.z + t * (b.z - a.z)
      segment.push(x, z)
      if (u % 225 === 0 && v % 225 === 0 && Math.floor(u / 50625) === Math.floor(v / 50625))
        edge[Math.floor(u / 50625)] = [x, z]
      // Once the rim is closer to the axis than the bend, exclude
      // the entire free flap using the original material crease.
      const col = (u % 225) * (1 - t) + (v % 225) * t
      const row = (id: number) => Math.floor((id % 50625) / 225)
      const bIndex = row(u) * (1 - t) + row(v) * t
      const flap = col < (224 - bIndex) * (Math.SQRT2 - 1)
      if (x <= 0 && col < 112 && (k <= approach.count || !flap)) bend = Math.min(bend, -x)
    }
    if (segment.length) contours.push(segment)
  }
  if (!edge[0] || !edge[1] || !Number.isFinite(bend)) throw Error('missing section')
  return { contours, edge, bend }
}

export function sideError(path: Kami, k: number) {
  return path.points(k)[4].distanceTo(new Vector3(0, 75 - hubY, 0))
}

// Area of air in the measured x-z strip, in mm². Between consecutive
// vertices the eight heights are affine. The midpoint rule integrates
// their differences exactly there provided the swept strip checks pass.
export function gapProfile(contours: number[][]) {
  const a = -stations.at(-1)!,
    b = -stations[0]
  const segments = contours.filter(([x, , u]) => Math.min(x, u) < b && Math.max(x, u) > a)
  const cuts = [a, b, ...segments.flatMap(([x, , u]) => [x, u]).filter((x) => x > a && x < b)].sort(
    (x, y) => x - y,
  )
  const areas = [0, 0, 0]
  const profile: { distance: number; gaps: number[] }[] = []
  for (let j = 1; j < cuts.length; j++) {
    const width = cuts[j] - cuts[j - 1]
    // Adjacent faces compute their common endpoint in opposite directions.
    if (width < 1e-12) continue
    const mid = (cuts[j] + cuts[j - 1]) / 2
    const active = segments.filter(([x, , u]) => x > mid !== u > mid)
    if (active.length !== 8) throw Error('incomplete four-ply profile')
    const at = (d: number) => {
      const z = active
        .map(([x, y, u, v]) => y + ((v - y) * (d - x)) / (u - x))
        .sort((a, b) => b - a)
      return [z[1] - z[2], z[3] - z[4], z[5] - z[6]]
    }
    // A projected tangent may have different one-sided limits.
    // Retain both rather than interpolating across it.
    for (const d of [cuts[j - 1], cuts[j]]) profile.push({ distance: -d, gaps: at(d) })
    const gaps = at(mid)
    for (let i = 0; i < 3; i++) areas[i] += width * gaps[i]
  }
  if (!profile.length) throw Error('empty profile')
  const peaks = areas.map((_, i) => profile.reduce((p, q) => (p.gaps[i] >= q.gaps[i] ? p : q)))
  return { areas, profile, peaks }
}
export function gapAreas(contours: number[][]) {
  return gapProfile(contours).areas
}
