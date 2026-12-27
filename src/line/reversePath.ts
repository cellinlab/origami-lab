import { Vector3 as V } from 'three'
import { tipOnly, edgeSteps } from './edgeCup.ts'
import type { Kami } from '../physics/kami.ts'
import { chartPose } from '../physics/square.ts'
import { kamiGauge } from '../physics/kami.ts'
import { fixture, sectors } from './handoff.ts'
import { rig } from './turnover.ts'

export const corner = 216,
  support = 207,
  stroke = 20
export const lipOffset = 1.3
export const landing = 510

function offsets(
  seed: Float64Array,
  bytes: ArrayBuffer,
  spec: { tag: number; steps: number; sum: number },
) {
  const [tag, count, minSum, size] = new Uint32Array(bytes, 0, 4)
  const ids: number[][] = []
  for (let i = 0; i < 115; i++) for (let j = i; j < 115; j++) if (i + j >= minSum) ids.push([i, j])
  if (
    tag !== spec.tag ||
    count !== spec.steps ||
    minSum !== spec.sum ||
    size !== ids.length ||
    bytes.byteLength !== 16 + count * size * 12
  )
    throw Error('reverse dimensions')
  const frames = [seed]
  for (let k = 0; k < count; k++) {
    const delta = new Int32Array(bytes, 16 + k * size * 12, size * 3)
    const p = frames[k].slice()
    ids.forEach(([i, j], a) => {
      for (let t = 0; t < 3; t++) {
        const d = delta[3 * a + t] / 2 ** 22
        if (Math.abs(d) > 2 || (i === j && t === 0 && d)) throw Error('invalid shift')
        p[3 * (115 * i + j) + t] += d
        if (i !== j) p[3 * (115 * j + i) + t] += t === 0 ? -d : d
      }
    })
    frames.push(p)
  }
  function poles(k: number) {
    if (!frames[k]) throw RangeError('reverse knot')
    return frames[k].slice()
  }
  function at(t: number) {
    if (!(t >= 0 && t <= 1)) throw RangeError('reverse time')
    const i = Math.round(t * count)
    if (Math.abs(t * count - i) > 1e-9) throw RangeError('expected a knot')
    return chartPose(poles(i), 112, 0, i, kamiGauge)
  }
  return { poles, count, at }
}
export const curlSteps = tipOnly + edgeSteps
export function decodeCurl(back: Pick<ReversePath, 'poles' | 'count'>, bytes: ArrayBuffer) {
  if (back.count !== stroke) throw Error('missing probe handoff')
  return offsets(back.poles(stroke), bytes, { tag: 0x314c5243, steps: curlSteps, sum: 144 })
}
// Each increment is in the original material chart. The untouched part
// includes both side grips and the entire wing on the rear receiver.
export function decodeReverse(sheet: Pick<Kami, 'count' | 'poles'>, bytes: ArrayBuffer) {
  if (sheet.count !== landing || bytes.byteLength < 16) throw Error('missing landing')
  const { poles, count, at } = offsets(sheet.poles(landing), bytes, {
    tag: 0x314b4350,
    steps: stroke,
    sum: 180,
  })
  function pose(k: number) {
    const state = at(k / count)
    function mark(j: number) {
      const { center, normal } = state.frame(
        new V(0, (j / fixture.samples - 0.5) * 150 * Math.SQRT2, 0),
      )
      const outer = (distance: number) => ({
        y: center.y + distance * normal.y,
        z: rig.landZ - center.z - distance * normal.z,
      })
      if (Math.abs(center.x) + Math.abs(normal.x) > 1e-7 || -normal.z < 0.85)
        throw Error('lost grip orientation')
      return outer
    }
    const cup = mark(corner),
      pad = mark(support)
    return {
      upper: cup(kamiGauge / 2),
      lower: pad(-kamiGauge / 2),
      ball: pad(-kamiGauge / 2 - fixture.nose),
      tip: mark(fixture.samples)(0),
    }
  }
  return { poles, count, at, pose }
}
export type ReversePath = ReturnType<typeof decodeReverse>

// Bind the lip to one set of material coordinates at touchdown. Subsequent
// frames carry the barycentric weights, even while the corner moves in Y.
export function rimBinding(x: Float64Array, tri: ArrayLike<number>, cy: number) {
  const candidates: number[] = []
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i],
      b = tri[i + 1],
      c = tri[i + 2]
    if (Math.max(a, b, c) >= 225 ** 2 || Math.abs(x[3 * a]) > 6 || Math.abs(x[3 * a + 1] - cy) > 6)
      continue
    candidates.push(i)
  }
  const bindings = Array.from({ length: sectors }, (_, i) => {
    const angle = (2 * Math.PI * i) / sectors
    const u = -4 * Math.cos(angle),
      v = cy + 4 * Math.sin(angle)
    for (const j of candidates) {
      const a = 3 * tri[j],
        b = 3 * tri[j + 1],
        c = 3 * tri[j + 2]
      const dx = x[b] - x[a],
        dy = x[b + 1] - x[a + 1],
        ex = x[c] - x[a],
        ey = x[c + 1] - x[a + 1]
      const det = dx * ey - dy * ex
      if (Math.abs(det) < 1e-12) continue
      const s = ((u - x[a]) * ey - (v - x[a + 1]) * ex) / det
      const t = (dx * (v - x[a + 1]) - dy * (u - x[a])) / det
      if (s >= -1e-9 && t >= -1e-9 && s + t <= 1 + 1e-9) return { a, b, c, s, t }
    }
    throw Error('unsupported reverse lip')
  })
  return (p: Float64Array) =>
    bindings.map(({ a, b, c, s, t }) => {
      const f = (j: number) => p[a + j] * (1 - s - t) + p[b + j] * s + p[c + j] * t
      return new V(-f(0), f(1), rig.landZ - f(2))
    })
}
