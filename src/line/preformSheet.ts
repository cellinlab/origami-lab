import { vertices } from './skins.ts'
import { sites, material, datum, type Site } from './preformMap.ts'
import { Vector3 } from 'three'

const n = 115,
  width = 3 * n * n,
  stride = (3 * n * (n + 1)) / 2
// Unrounded entry net followed by 74 fold and 14 lift increments. The
// unfolding is an exact reversal, including the inserted half step.
export function unpackForm(data: ArrayBuffer) {
  if (data.byteLength !== width * 8 + 88 * stride * 4) throw Error('B07 size')
  const home = new Float64Array(data, 0, width)
  if (home.some((x) => !Number.isFinite(x) || Math.abs(x) > 130)) throw Error('B07 entry')
  const delta = new Int32Array(data, width * 8)
  const nets = [home]
  for (let k = 1; k <= 88; k++) {
    const a = nets[k === 75 ? 0 : k - 1],
      b = new Float64Array(width)
    let m = (k - 1) * stride
    for (let i = 0; i < n; i++)
      for (let j = i; j < n; j++)
        for (let d = 0; d < 3; d++) {
          const idx = 3 * (n * i + j) + d,
            v = (Math.round(a[idx] * 2 ** 23) + delta[m++]) / 2 ** 23
          if (Math.abs(v) > 130 || (i === j && d === 0 && v !== 0)) throw Error('B07 controls')
          b[idx] = v
          b[3 * (n * j + i) + d] = d === 0 ? -v : v
        }
    nets.push(b)
  }
  function poles(k: number) {
    if (!Number.isInteger(k) || k < 0 || k > 162) throw RangeError('B07 knot')
    return nets[k <= 74 ? k : k <= 148 ? 148 - k : k - 74]
  }
  const cache = new Map<number, Float64Array>()
  function skin(k: number) {
    const i = k <= 148 ? Math.min(k, 148 - k) : k
    if (!cache.has(i)) {
      if (cache.size >= 4) cache.delete(cache.keys().next().value!)
      cache.set(i, vertices(poles(i)))
    }
    return cache.get(i)!
  }
  return { poles, skin }
}
export type FormSheet = ReturnType<typeof unpackForm>
export const sectors = 48
function stencil(site: Site, a?: number) {
  const [x, y, r] = sites[site]
  return material(
    x + (a === undefined ? 0 : r * Math.cos(a)),
    y + (a === undefined ? 0 : r * Math.sin(a)),
  )
}
export const siteNames = Object.keys(sites) as Site[]
export const rims = Object.fromEntries(
  siteNames.map((s) => [
    s,
    [
      stencil(s),
      ...Array.from({ length: sectors }, (_, j) => stencil(s, (2 * Math.PI * j) / sectors)),
    ],
  ]),
) as Record<Site, ReturnType<typeof stencil>[]>
export function readSite(v: Float64Array, s: Site, j = 0) {
  const p = new Vector3(0, 0, datum)
  for (const { weight: w, index: i } of rims[s][j]) {
    p.x += w * v[i * 3]
    p.y += w * v[i * 3 + 1]
    p.z += w * v[i * 3 + 2]
  }
  return p
}

// The two faces of the 72 µm sheet have different projected offsets.
// Measure the tutorial's edge on the midsurface, grid point (0,112).
export function edgeX(v: Float64Array) {
  const a = 3 * 112 * 225
  return (v[a] + v[a + 3 * 225 * 225]) / 2
}
