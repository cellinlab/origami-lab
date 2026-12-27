import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { screen, gauge as original } from '../../src/physics/prefold.ts'
import { chart } from '../../src/physics/feed.ts'
import { sequenceMesh } from '../../src/physics/sequenceMesh.ts'
import { inclination, increments } from '../../src/physics/tuckMesh.ts'
import { spine } from '../../src/physics/spine.ts'
import { director, transport, spineMesh } from '../../src/physics/spineMesh.ts'
import { materialCoordinates, section } from '../../src/physics/tuckProbe.ts'
import { spineGauges, patchBounds, spinePlane, spineStation } from '../../src/physics/spineProbe.ts'
const gauge = process.argv.includes('--kami') ? 0.072 : original
const half = gauge / 2
function layers() {
  const source = sequenceMesh()
  const mesh = spineMesh(source, true, undefined, gauge)
  const xy = materialCoordinates(mesh, source.first.frame(0))
  const pos = mesh.frame(mesh.steps)
  let gap = Infinity,
    small = Infinity,
    large = 0
  for (let i = -5; i <= 5; i++)
    for (let j = -5; j <= 5; j++) {
      const group = section(
        mesh,
        xy,
        spineStation[0] + i * 0.01,
        spineStation[1] + j * 0.01,
        pos,
        spinePlane,
      )
      assert.equal(group.map((x) => x.sector).join(''), '4123321458766785')
      group.forEach((layer, k) => {
        assert.equal(layer.sector, layer.label)
        assert.equal(layer.tip, k >= 4 && k < 12)
        const length = layer.to - layer.from
        small = Math.min(small, length)
        large = Math.max(large, length)
        if (k) gap = Math.min(gap, layer.from - group[k - 1].to)
      })
    }
  assert(gap > 0)
  console.log('121 probes, gap & oblique through lengths', { gap, small, large })
}
layers()
console.log('far cylindrical regions', spineGauges(60, gauge), patchBounds(gauge))
const chartPoints = chart().filter(({ y }) => y >= 0)
const frames = Array.from({ length: increments + 1 }, (_, i) => spine(inclination(i)).map)
function derivatives(x: number, y: number, i: number, eps: number) {
  const map = frames[i]
  function at(x: number, y: number, z: number) {
    return new Vector3(...transport(map, director({ x, y, z }), gauge))
  }
  const d = at(x, y, half)
    .sub(at(x, y, -half))
    .divideScalar(gauge)
  function skin(z: number) {
    const a = at(x + eps, y, z)
      .sub(at(x - eps, y, z))
      .divideScalar(2 * eps)
    const b = at(x, y + eps, z)
      .sub(at(x, y - eps, z))
      .divideScalar(2 * eps)
    return { a, b }
  }
  return { d, lo: skin(-half), hi: skin(half) }
}
type J = ReturnType<typeof derivatives>
// Check a lower bound on the signed volume factor at each sampled
// material column, allowing the entire time interval and depth. Each
// tangent is bilinear in time and depth. Polarize det(a,b,d) to obtain
// the degree (3,2) Bernstein coefficients. d has no depth dependence.
function orientation(p: J, q: J) {
  const control = new Float64Array(12)
  const sides = [p.lo, p.hi, q.lo, q.hi]
  const cross = new Vector3()
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      cross.crossVectors(sides[i].a, sides[j].b)
      const idx = 3 * ((i >> 1) + (j >> 1)) + (i & 1) + (j & 1)
      control[idx] += cross.dot(p.d)
      control[idx + 3] += cross.dot(q.d)
    }
  let least = Infinity
  for (let i = 0; i < 12; i++) {
    const count = (i % 3 === 1 ? 2 : 1) * (i < 3 || i >= 9 ? 1 : 3)
    least = Math.min(least, control[i] / count)
  }
  return least
}
function stretches(p: J, depth: number) {
  const a = p.lo.a.clone().lerp(p.hi.a, depth)
  const b = p.lo.b.clone().lerp(p.hi.b, depth)
  const mid = (a.lengthSq() + b.lengthSq()) / 2
  const gap = Math.hypot(a.lengthSq() - b.lengthSq(), 2 * a.dot(b)) / 2
  const normal = a.cross(b).normalize()
  return [Math.sqrt(Math.max(0, mid - gap)), Math.sqrt(mid + gap), normal.dot(p.d)]
}
function audit(points: typeof chartPoints, eps: number) {
  const limits = [Infinity, 0, Infinity, 0, Infinity, Infinity, Infinity, 0]
  const labels: string[] = []
  const ids = new Set<number>()
  for (const [j, { x, y }] of points.entries()) {
    let last: J | undefined
    for (let i = 0; i < frames.length; i++) {
      const v = derivatives(x, y, i, eps)
      function keep(id: number, value: number, depth = 0, largest = false) {
        assert(Number.isFinite(value))
        if (largest ? value > limits[id] : value < limits[id]) {
          limits[id] = value
          labels[id] = [j, i, depth].join('/')
        }
      }
      for (const depth of [0, 0.5, 1]) {
        const [lo, hi, projection] = stretches(v, depth)
        keep(0, lo, depth)
        keep(1, hi, depth, true)
        if (depth === 0.5) {
          keep(2, lo)
          keep(3, hi, depth, true)
          keep(4, projection)
        }
      }
      keep(7, Math.abs(v.d.length() - 1), 0, true)
      if (last) {
        keep(5, orientation(last, v))
        keep(6, 0.5 * last.d.clone().add(v.d).length())
      }
      last = v
    }
  }
  for (const key of labels) ids.add(Number(key.split('/')[0]))
  console.log('points', points.length, 'eps', eps)
  console.log(
    'skin+mid, mid, normal projection, volume bound, time-mid director, length error',
    limits,
    labels,
  )
  assert(limits[7] < 1e-9)
  return { limits, focus: [...ids].map((i) => points[i]) }
}
const { limits, focus } = audit(chartPoints, 1e-5)
audit(focus, 5e-6)
if (
  process.argv.includes('--accept') &&
  !(limits[0] >= 1 - screen && limits[1] <= 1 + screen && limits[5] > 0)
) {
  console.error('REJECT: outside material limits')
  process.exitCode = 1
}
