import { Vector3 } from 'three'
import { fiducials, type Petal } from './petal.ts'
import { chartPose } from './square.ts'

export const kamiGauge = 0.072
const cells = 112,
  width = 3 * 115 ** 2

// The two gauges share every original knot. The replay index counts the
// additional half-steps, while the ruler and comparisons retain parent time.
export function decodeKami(parent: Petal, bytes: ArrayBuffer) {
  if (bytes.byteLength < 16 || parent.fork !== 400 || parent.open !== 146)
    throw Error('missing Kami parent')
  const [tag, n, size, stride] = new Uint32Array(bytes, 0, 4)
  if (
    tag !== 0x314d414b ||
    n !== parent.count ||
    stride !== width ||
    !size ||
    size > n ||
    bytes.byteLength !== 16 + 4 * (width + 1) * size
  )
    throw Error('Kami dimensions')
  const extra = new Map<number, Float64Array>()
  let last = -1,
    maxShift = 0
  for (let i = 0; i < size; i++) {
    const base = 16 + 4 * (width + 1) * i
    const k = new Uint32Array(bytes, base, 1)[0]
    if (k <= last || k >= n || (k >= parent.tip && k < parent.open))
      throw Error('invalid Kami span')
    last = k
    const d = new Int32Array(bytes, base + 4, width),
      a = parent.poles(k),
      b = parent.poles(k + 1)
    for (let j = 0; j < width; j += 3)
      maxShift = Math.max(maxShift, Math.hypot(d[j], d[j + 1], d[j + 2]) / 2 ** 23)
    if (maxShift > 0.1) throw Error('excessive correction')
    const q = a.map((x, j) => (x + b[j]) / 2 + d[j] / 2 ** 23)
    for (let u = 0; u < 115; u++)
      for (let v = u; v < 115; v++) {
        const j = 3 * (u * 115 + v),
          r = 3 * (v * 115 + u)
        if (q[j] !== -q[r] || q[j + 1] !== q[r + 1] || q[j + 2] !== q[r + 2])
          throw Error('asymmetric correction')
      }
    extra.set(k, q)
    if (k < parent.tip) extra.set(parent.open - 1 - k, q)
  }
  const labels: number[] = [],
    index: number[] = []
  for (let k = 0; k <= n; k++) {
    index.push(labels.length)
    labels.push(k)
    if (extra.has(k)) labels.push(k + 0.5)
  }
  const count = labels.length - 1
  function tick(label: number) {
    if (!(label >= 0 && label <= n)) throw RangeError('parent label')
    const k = Math.floor(label)
    return index[k] + (label - k) * (extra.has(k) ? 2 : 1)
  }
  function poles(i: number) {
    const l = labels[i]
    if (l === undefined) throw RangeError('Kami knot')
    return Number.isInteger(l) ? parent.poles(l) : extra.get(Math.floor(l))!.slice()
  }
  function at(q: number) {
    if (!(q >= 0 && q <= 1)) throw RangeError('Kami position')
    const t = q * count,
      r = Math.round(t),
      k = Math.abs(t - r) < 1e-11 ? r : t
    const i = Math.floor(k),
      a = poles(i)
    if (k !== i) {
      const b = poles(i + 1)
      for (let j = 0; j < width; j++) a[j] += (b[j] - a[j]) * (k - i)
    }
    return chartPose(a, cells, 0, i, kamiGauge)
  }
  function points(i: number) {
    const state = at(i / count)
    return fiducials.map((u) => state.frame(u).center)
  }
  return {
    labels,
    index,
    tick,
    count,
    poles,
    at,
    points,
    maxShift,
    open: index[parent.open],
    held: index[parent.held],
    fork: index[parent.fork],
    edits: [...extra.keys()].sort((a, b) => a - b),
  }
}
export type Kami = ReturnType<typeof decodeKami>
export const locationInSpan = 0.4818417225647081
const a = (0.1895569543894976 * 150) / cells,
  b = (55.06863534459908 * 150) / cells
export const paperMark = new Vector3(
  (a - b) / Math.SQRT2,
  (a + b - 150) / Math.SQRT2,
  -kamiGauge / 2,
)

// Smallest in-plane stretch on the analytical back skin. Compare the
// identical material point, including on the counterfactual thicker skin.
export function compressionAt(
  state: ReturnType<typeof chartPose>,
  z: number,
  eps = 1e-4,
  mark = paperMark,
) {
  function point(dx: number, dy: number) {
    const { center, normal } = state.frame(mark.clone().add(new Vector3(dx, dy, 0)))
    return center.addScaledVector(normal, z)
  }
  const u = point(eps, 0)
    .sub(point(-eps, 0))
    .divideScalar(2 * eps)
  const v = point(0, eps)
    .sub(point(0, -eps))
    .divideScalar(2 * eps)
  return (
    1 -
    Math.sqrt(
      (u.lengthSq() + v.lengthSq() - Math.hypot(u.lengthSq() - v.lengthSq(), 2 * u.dot(v))) / 2,
    )
  )
}
export function comparePaper(path: Kami, parent: Petal, label: number, eps = 1e-4) {
  const state = parent.at(label / parent.count)
  return [
    compressionAt(state, -0.0355, eps),
    compressionAt(state, -kamiGauge / 2, eps),
    compressionAt(path.at(path.tick(label) / path.count), -kamiGauge / 2, eps),
  ]
}
