import { decodeCurl, decodeReverse, landing } from './reversePath.ts'
import { vertices } from './skins.ts'
import { sites, material, datum, type Site } from './preformMap.ts'
import { Vector3 } from 'three'

const n = 115,
  width = 3 * n * n,
  stride = (3 * n * (n + 1)) / 2
// Unrounded entry net, forward folds and 362 lift and gathering increments. The
// unfolding is an exact reversal, including the inserted half step.
export function unpackForm(data: ArrayBuffer, reverse?: ArrayBuffer, curl?: ArrayBuffer) {
  const [magic, turn, peak, lifts] = new Uint32Array(data, 0, 4)
  if (magic !== 0x33463742 || turn <= 34 || peak <= turn || lifts !== 362) throw Error('B07 header')
  const open = 2 * peak,
    last = open + lifts
  if (data.byteLength !== 16 + width * 8 + (peak + lifts) * stride * 4) throw Error('B07 size')
  const home = new Float64Array(data, 16, width)
  if (home.some((x) => !Number.isFinite(x) || Math.abs(x) > 130)) throw Error('B07 entry')
  const delta = new Int32Array(data, 16 + width * 8)
  const nets = [home]
  for (let k = 1; k <= peak + lifts; k++) {
    const a = nets[k === peak + 1 ? 0 : k - 1],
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
    if (!Number.isInteger(k) || k < 0 || k > last) throw RangeError('B07 knot')
    return nets[k <= peak ? k : k <= open ? open - k : k - peak]
  }
  const back = reverse && decodeReverse({ count: landing, poles: () => poles(last) }, reverse)
  const stroke = back && curl && decodeCurl(back, curl)
  const cache = new Map<number, Float64Array>()
  function skin(k: number, reverseK = 0, curlK = 0) {
    if (!Number.isInteger(k) || k < 0 || k > last || !Number.isInteger(reverseK))
      throw RangeError('invalid skin index')
    if (reverseK && (!back || k !== last || reverseK < 0)) throw Error('invalid continuation')
    if (!Number.isInteger(curlK) || (curlK && (!back || !stroke || reverseK !== back.count)))
      throw Error('invalid ball stroke')
    k += reverseK + curlK
    const i = k <= open ? Math.min(k, open - k) : k
    if (!cache.has(i)) {
      if (cache.size >= 8) cache.delete(cache.keys().next().value!)
      cache.set(
        i,
        vertices(curlK ? stroke!.poles(curlK) : reverseK ? back!.poles(reverseK) : poles(i)),
      )
    }
    return cache.get(i)!
  }
  return { poles, skin, turn, peak, open, last }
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
export function edgeCoordinate(v: Float64Array, axis: 0 | 1 | 2, right = false) {
  const a = 3 * 112 * (right ? 1 : 225) + axis
  return (v[a] + v[a + 3 * 225 * 225]) / 2
}

export const edgeX = (v: Float64Array, right = false) => edgeCoordinate(v, 0, right)
