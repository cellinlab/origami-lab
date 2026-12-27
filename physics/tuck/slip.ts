// Evaluate both material maps on the SAME domain in carrier space.
// Integrate in reference area, using the inverse chart Jacobian.
import { Vector3 } from 'three'
import { flow, strips, rootBound } from '../../src/physics/tuckSlip.ts'
import { inclination, increments } from '../../src/physics/tuckMesh.ts'
import { hinge } from '../../src/physics/tuck.ts'
import { gauge } from '../../src/physics/prefold.ts'
const dx = 1e-5
const entry = () => ({ lo: 1, hi: 1, rms: 0, weight: 0 })
function stats(i: number, n: number) {
  const bend = hinge(inclination(i))
  const { label } = flow(i)
  return strips.map(({ lo, hi, width }) => {
    const values = [entry(), entry()]
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const l = lo + ((hi - lo) * (a + 0.5)) / n,
          u = (width * (b + 0.5)) / n
        const du = (label(u + dx, l) - label(u - dx, l)) / (2 * dx)
        const dl = (label(u, l + dx) - label(u, l - dx)) / (2 * dx)
        for (const depth of [-gauge / 2, 0, gauge / 2]) {
          function at(u: number, l: number) {
            return new Vector3(...bend(u, l, depth))
          }
          const U = at(u + dx, l)
            .sub(at(u - dx, l))
            .multiplyScalar(0.5 / dx)
          const L = at(u, l + dx)
            .sub(at(u, l - dx))
            .multiplyScalar(0.5 / dx)
          for (const [id, w] of [1, du].entries()) {
            if (id) {
              U.divideScalar(w)
              L.addScaledVector(U, -dl)
            }
            const c = values[id]
            const mid = 0.5 * (U.lengthSq() + L.lengthSq()),
              gap = 0.5 * Math.hypot(U.lengthSq() - L.lengthSq(), 2 * U.dot(L))
            const x = Math.sqrt(mid - gap),
              y = Math.sqrt(mid + gap)
            c.lo = Math.min(c.lo, x)
            c.hi = Math.max(c.hi, y)
            c.rms += w * ((1 - x) ** 2 + (1 - y) ** 2)
            c.weight += w
          }
        }
      }
    return values.map(({ lo, hi, rms, weight }) => ({ lo, hi, rms: Math.sqrt(rms / weight) }))
  })
}
for (const n of [48, 96]) {
  const history = Array.from({ length: increments + 1 }, (_, i) => stats(i, n))
  for (const j of [0, 1])
    for (const k of [0, 1]) {
      const list = history.map((v) => v[j][k])
      console.log(
        n,
        j,
        k,
        'min',
        Math.min(...list.map((v) => v.lo)),
        'max',
        Math.max(...list.map((v) => v.hi)),
        'peak rms',
        Math.max(...list.map((v) => v.rms)),
        'end',
        list.at(-1),
      )
    }
}

for (const n of [2, 32, 256]) console.log('root projection lower bound', n, rootBound(n))
