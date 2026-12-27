import { bore, end, neck, petalHalf, tip, wrap, choosePitch, type Base } from './wrap.ts'
import { gauge } from './prefold.ts'
import type { Step } from './body.ts'
const { PI } = Math
const pitch = choosePitch()
export const cases = [
  { name: '提起前页', step: 9, trial: wrap(9) },
  { name: '紧叠', step: 17, trial: wrap(17) },
  { name: '调整层距', step: 17, trial: wrap(17, pitch) },
  { name: '放开滑移', step: 17, trial: wrap(17, pitch, 1) },
  { name: '加宽折区', step: 17, trial: wrap(17, pitch, 0, true) },
] as const
export const ticks = 60

// Build a single manifold skin with shared seam vertices. At the two
// point ends of the petal, both sides converge to one vertex per skin.
export function strip(step: Step, pitch: number) {
  const points: Base[] = [],
    faces: number[] = [],
    rim: number[] = []
  const id = (p: Base) => points.push(p) - 1
  function tri(a: number, b: number, c: number) {
    if (a !== b && b !== c && c !== a) faces.push(a, b, c)
  }
  const shape = neck(pitch)
  const across = 24,
    arc = 10
  const count = step === 17 ? 8 * (across + arc) : 1
  const n = step === 17 ? 104 : 88
  for (const skin of [gauge / 2, -gauge / 2]) {
    const start = points.length,
      links: number[] = []
    let prev: number[] = []
    for (let i = 0; i <= n; i++) {
      const row: number[] = []
      if (step === 17) {
        const { cuts, at } = shape.ring(bore + ((end - bore) * i) / n)
        const t = [0]
        for (let j = 0; j < 8; j++) {
          const parts = j % 2 ? across : arc
          for (let k = 1; k <= parts; k++) t.push(cuts[j] + ((cuts[j + 1] - cuts[j]) * k) / parts)
        }
        for (let j = -count / 2; j <= count / 2; j++)
          row.push(id(at(Math.sign(j) * t[Math.abs(j)], skin)))
      } else {
        // y stations are dense only in the fold. The tails stay straight.
        const b =
          i === 0
            ? -petalHalf
            : i === n
              ? tip
              : i === 1
                ? -3
                : i === n - 1
                  ? 3
                  : 6 * ((i - 1) / (n - 2) - 0.5)
        const a = b < 0 ? petalHalf + b : petalHalf * (1 - b / tip)
        row.push(id({ a, b, z: skin }))
        row.push(a === 0 ? row[0] : id({ a: -a, b, z: skin }))
      }
      const [a, b] = [row[0], row[count]]
      links.push(a - start, b - start)
      if (i) {
        for (let j = 0; j < count; j++) {
          const [p, q] = [prev[j], prev[j + 1]],
            r = row[j],
            s = row[j + 1]
          if (skin > 0) {
            tri(p, r, q)
            tri(q, r, s)
          } else {
            tri(p, q, r)
            tri(q, s, r)
          }
        }
      }
      if (skin > 0) {
        if (!i) rim.push(...row.slice().reverse())
        else rim.push(a)
        if (i === n) rim.push(...row.slice(1))
      }
      prev = row
    }
    if (skin > 0) for (let i = n - 1; i > 0; i--) rim.push(links[2 * i + 1])
  }
  const half = points.length / 2
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length]
    tri(a, b + half, b)
    tri(a, a + half, b + half)
  })
  return { points, faces, half, cols: count + 1 }
}

export function display(index: number) {
  const { trial, step } = cases[index]
  const mesh = strip(step, trial.pitch)
  const { points } = mesh
  function frame(k: number) {
    if (!(Number.isInteger(k) && k >= 0 && k <= ticks)) throw RangeError('frame')
    const { map } = trial.bend(PI * (k / ticks))
    const data = new Float32Array(3 * points.length)
    for (let i = 0; i < points.length; i++) {
      const v = map(points[i])
      data[3 * i] = v.x
      data[3 * i + 1] = v.y
      data[3 * i + 2] = v.z
    }
    return data
  }
  return { ...mesh, frame }
}
