import { Vector3 } from 'three'
import rays from './closureRays.json' with { type: 'json' }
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
export function extendKami(base: Kami, bytes: ArrayBuffer): Kami {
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
    added: Float64Array[] = []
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
export function columns(path: Kami, k: number, first: number) {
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
  return rays.bands.map(({ x, faces }) => {
    const hits = new Map<number, number>()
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
      if (Math.min(r / sum, s / sum, t / sum) < -1e-9) continue
      hits.set(label, (a.z * r + b.z * s + c.z * t) / sum)
    }
    const ordered = Array.from(hits, ([label, z]) => ({ label, z })).sort((a, b) => b.z - a.z)
    const rim = hits.has(12)
    const layers = [1, 2, 3, 4].map(
      (id) => !(id === 1 && rim) && hits.has(id * 10) && hits.has(id * 10 + 1),
    )
    return { x, hits: ordered, rim, layers, count: layers.filter(Boolean).length }
  })
}
