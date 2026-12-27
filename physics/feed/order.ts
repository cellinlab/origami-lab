import { bill, mm, billSlope } from '../../src/models/crane/pattern.ts'
import { base, type Field } from '../../src/physics/feed.ts'
import { neck } from '../../src/physics/wrap.ts'
import report from '../../src/physics/feed.json' with { type: 'json' }
const { sin, cos, atan2, PI, hypot, tan, abs } = Math
const u = PI / 16

// Transport 441 initially vertical lines with the bend. On a single
// such line the middle surface positions rotate as one normal stack.
// At fixed chart q the particle label is affine in time. Its endpoints
// decide containment in each convex 11.25 degree material sector.
export function trackLayers(data: Field, divisions = 20) {
  const { q, pivotX, pivotY } = neck(report.pitch, true)
  const c = hypot(1, billSlope)
  let flat = 0,
    initial = 0,
    last = 0,
    always = 0
  for (let i = 0; i <= divisions; i++)
    for (let j = 0; j <= divisions; j++) {
      const r = 6 + (8 * i) / divisions,
        f = (0.1 + (0.8 * j) / divisions) * u
      const x = pivotX + r * sin(f),
        y = pivotY + r * cos(f) - bill * mm
      if (x <= 0 || x >= y * tan(u)) continue
      flat++
      const pile = []
      for (const sign of [-1, 1])
        for (const [k, [a, b]] of q.entries()) {
          const rho = hypot(x - a, y - b)
          const theta = atan2(x - a, y - b)
          const angle = sign * (k % 2 ? (k + 1) * u - theta : k * u + theta)
          const point = { x: rho * cos(angle), y: rho * sin(angle) }
          const p = base(point)
          if (
            abs((p.a - billSlope * p.b) / c + pivotX - x) > 1e-9 ||
            abs(pivotY - (billSlope * p.a + p.b) / c - y) > 1e-9
          )
            throw Error('missed layer')
          const index = sign > 0 ? 4 - k : 5 + k
          function inside(v: typeof point) {
            const offset = atan2(v.y, v.x) * sign - k * u
            return offset > 1e-9 && offset < u - 1e-9
          }
          pile.push({ index, z: p.z, first: inside(point), end: inside(data.materialAt(point, 1)) })
        }
      pile.sort((a, b) => b.z - a.z)
      if (
        pile.map((s) => s.index).join() !== '4,1,2,3,6,7,8,5' ||
        pile.some((p, j) => abs(p.z - (3.5 - j) * report.pitch) > 1e-9)
      )
        throw Error('wrong layer order')
      if (pile.every((s) => s.first)) initial++
      if (pile.every((s) => s.end)) last++
      if (pile.every((s) => s.first && s.end)) always++
    }
  return { flat, initial, last, always }
}
