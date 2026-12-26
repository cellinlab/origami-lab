// Emit the exact rigid solution at every action boundary. Refine intervals
// by the change of the deformation gradient, including the fastest small
// triangle, not only by the world speed of the largest corner.
import { writeFileSync } from 'node:fs'
import { assisted, simulate as fold } from '../src/models/crane/fold.ts'
import { triangles } from '../src/models/crane/pattern.ts'
import type { Pose } from '../src/models/crane/pattern.ts'
const setup = process.argv[4] === 'assisted' ? assisted : undefined
const knots = [
  1,
  1.5,
  2,
  2.5,
  3,
  3.25,
  3.625,
  4,
  4.375,
  4.75,
  5,
  6,
  7,
  7.5,
  8,
  8 + 1 / 3,
  9,
  9.25,
  9.5,
  10,
  11,
  12,
  13,
  14,
  15,
  16,
  16.2,
  16.4,
  17,
  ...(setup ? [17.4] : []),
  18,
]

const simulate = (t: number, strict: boolean) => fold(t, strict, setup)
const ref = simulate(1, true)
const elements = triangles.map(({ ids: [a, b, c] }) => {
  const u = ref[b].clone().sub(ref[a]),
    v = ref[c].clone().sub(ref[a])
  const f = v.dot(u) / u.lengthSq()
  return { a, b, c, f, w: u.length(), h: v.addScaledVector(u, -f).length() }
})
function angular(p: Pose, q: Pose) {
  const d = p.map((v, i) => v.clone().sub(q[i]))
  let max = 0
  for (const { a, b, c, f, w, h } of elements) {
    const x = d[b].clone().sub(d[a])
    const y = d[c].clone().sub(d[a]).addScaledVector(x, -f)
    max = Math.max(max, x.lengthSq() / (w * w) + y.lengthSq() / (h * h))
  }
  return Math.sqrt(max)
}
const samples: [number, Pose][] = [[1, ref]]
const angle = Number(process.argv[3] ?? 0.08)
function visit(s: number, t: number, p: Pose, q: Pose) {
  const u = (s + t) / 2,
    r = simulate(u, true)
  if (t - s > 0.03125 || Math.max(angular(p, q), angular(p, r), angular(r, q)) > angle) {
    if (t - s < 1e-9) throw Error('nonconvergent reference')
    visit(s, u, p, r)
    visit(u, t, r, q)
  } else samples.push([t, q])
}
for (let i = 1; i < knots.length; i++) {
  const t = knots[i],
    [s, p] = samples.at(-1)!
  visit(s, t, p, simulate(t, true))
}
console.log('nodes', ref.length, 'triangles', triangles.length, 'reference knots', samples.length)
const chunks = [
  new Uint32Array([
    ref.length,
    triangles.length,
    samples.length,
    ...triangles.flatMap((t) => t.ids),
  ]),
  ...samples.map(([t, p]) => new Float64Array([t, ...p.flatMap((v) => v.toArray())])),
]
writeFileSync(process.argv[2], Buffer.concat(chunks.map((c) => Buffer.from(c.buffer))))
