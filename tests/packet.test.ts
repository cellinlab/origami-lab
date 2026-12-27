import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector2 } from 'three'
import { H, bill, billSlope, mm, tilt, triangles } from '../src/models/crane/pattern.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
import { footprint, packet, packetGap } from '../src/physics/packet.ts'
import type { Step } from '../src/physics/body.ts'

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b)

// Intersect actual folded triangles at fixed stations. Count the plies
// independently of the affine formula. The petal lifts only its front
// cap and wing. The beak precrease catches the entire neck packet.
function sections(step: Step) {
  const neck = step === 17
  const pose = simulate(neck ? 16 : 8 + 1 / 3, true)
  const theta = 2 * Math.atan(tilt(-1))
  const D = new Vector2(-Math.sin(theta), Math.cos(theta))
  const E = new Vector2(-Math.cos(theta), -Math.sin(theta))
  const P = new Vector2(0, H * mm)
  if (neck) P.addScaledVector(D, (H + 1 - bill) * mm)
  const axis = neck ? E.clone().addScaledVector(D, billSlope).normalize() : new Vector2(1, 0)
  const normal = neck ? D.clone().addScaledVector(E, -billSlope).normalize() : new Vector2(0, -1)
  const polys = triangles.flatMap(({ ids, face: f }) => {
    if (neck ? f.s > 0 || f.facet < 3 : f.s < 0 || f.f < 0 || f.facet > 1) return []
    const points = ids.map((id) => {
      const p = pose[id]
      close(p.z, 0)
      const v = new Vector2(p.x, p.y).sub(P)
      return { a: v.dot(axis), b: v.dot(normal) }
    })
    return [points]
  })
  return (a: number) =>
    polys.flatMap((points) => {
      const cuts = points.flatMap((p, j) => {
        const q = points[(j + 1) % 3]
        return p.a <= a === q.a <= a ? [] : [p.b + ((q.b - p.b) * (a - p.a)) / (q.a - p.a)]
      })
      return cuts.length ? [{ low: Math.min(...cuts), high: Math.max(...cuts) }] : []
    })
}

test('the flat tutorial facets cover the transverse width exactly, one or eight times', () => {
  for (const step of [9, 17] as const) {
    const g = footprint(step),
      cut = sections(step)
    for (let i = 0; i < 41; i++) {
      const a = (g.length * (i + 0.37)) / 41
      const { minus, plus } = g.runs(a)
      const runs = cut(a)
      close(Math.min(...runs.map((s) => s.low)), -minus)
      close(Math.max(...runs.map((s) => s.high)), plus)
      const breaks = runs.flatMap((s) => [s.low, s.high]).sort((a, b) => a - b)
      for (let j = 1; j < breaks.length; j++) {
        if (breaks[j] - breaks[j - 1] < 1e-8) continue
        const b = (breaks[j] + breaks[j - 1]) / 2
        assert.equal(runs.filter((s) => s.low < b && s.high > b).length, g.plies)
      }
    }
  }
})

test('in the neck even an off-centre zero-gap half-circle exceeds every available chord', () => {
  for (const step of [9, 17] as const) {
    const g = footprint(step)
    for (let j = 0; j <= 1000; j++) {
      const { minus, plus } = g.runs(g.length * (j / 1000))
      assert.ok(minus + plus <= g.maxChord + 1e-9)
      assert.ok(2 * Math.min(minus, plus) <= g.centered + 1e-9)
    }
    close(footprint(step, g.criticalThickness).needed, g.maxChord)
  }
  const g = footprint(17)
  close(g.maxChord, 5.936339781080692)
  close(g.centered, 4.769785513188113)
  close(g.needed, 7.137698508956009)
  close(g.criticalThickness, 0.059049863752)
  assert.ok(g.needed > g.maxChord)
  const cut = packet(17, g.best, Math.PI)
  close((cut.turn * 180) / Math.PI, 118.460589115)
  close(cut.turn, cut.limit)
  assert.ok(!cut.fits)
  assert.ok(packet(17, g.best, cut.limit).fits)
  assert.ok(packet(17, g.best, Math.PI, 0.04).fits)
  assert.ok(packet(9, footprint(9).length / 2, Math.PI).fits)
  assert.ok(!packet(9, footprint(9).length - 0.1, Math.PI).fits)
  for (const x of [NaN, -0.1, Infinity]) {
    assert.throws(() => packet(9, x, 0))
    assert.throws(() => packet(17, 1, x))
    assert.throws(() => packet(17, 1, 0, x))
    assert.throws(() => cut.layer(x))
    assert.throws(() => cut.layer(0).at(0, x))
  }
})
test('continuous arc construction keeps the through-thickness derivative and tangent tails', () => {
  for (const step of [9, 17] as const) {
    const g = footprint(step)
    for (let j = 0; j <= 36; j++) {
      const theta = Math.PI * (j / 36)
      const sect = packet(step, step === 9 ? g.length / 2 : g.best, theta)
      for (let i = 0; i < g.plies; i++) {
        const { at, r, w } = sect.layer(i)
        const h = gauge / 2
        for (let k = 0; k <= 20; k++) {
          const b = k === 20 ? sect.plus : (sect.plus + sect.minus) * (k / 20) - sect.minus
          const low = at(b, -h),
            high = at(b, h)
          close(Math.hypot(low.x - high.x, low.y - high.y), gauge)
          if (!j) {
            close(high.x, b)
            close(high.y, h - i * (gauge + packetGap))
          }
          if (b === -sect.minus || b === sect.plus || Math.abs(Math.abs(b) - w) < 1e-6) continue
          for (const z of [-h, 0, h]) {
            const u = at(b - 1e-6, z),
              v = at(b + 1e-6, z),
              p = at(b, z)
            const dx = (v.x - u.x) / 2e-6,
              dy = (v.y - u.y) / 2e-6
            close(dx, p.stretch * Math.cos(p.phi), 1e-7)
            close(dy, p.stretch * Math.sin(p.phi), 1e-7)
            assert.ok(p.stretch >= 1 - screen && p.stretch <= 1 + screen)
          }
        }
        if (w > 0 && w < Math.min(sect.plus, sect.minus)) {
          close(at(w).phi, theta)
          close(at(-w).x, sect.center.x)
          close(at(w).x, sect.center.x + r * Math.sin(theta))
        }
      }
    }
  }
})

test('separation is the distance to one convex cone even when the arc reaches an edge', () => {
  // In this 2D basis the two generating rays point left and along the
  // exit tangent. The projection onto either ray can be its endpoint.
  for (const d of [0.03, 0.071, 0.12]) {
    const g = footprint(17, d)
    for (const a of [0, 1, g.best, g.length - 0.001, g.length]) {
      for (const angle of [0, 1e-8, 0.31, 1.59, 2.4, Math.PI]) {
        const p = packet(17, a, angle, d)
        for (let i = 0; i < g.plies; i++) {
          const layer = p.layer(i)
          for (const b of [-p.minus, -p.minus / 2, 0, p.plus / 2, p.plus]) {
            for (const z of [-d / 2, 0, d / 2]) {
              const v = layer.at(b, z)
              const x = v.x - p.center.x,
                y = v.y - p.center.y
              const project = (u: number, w: number) => {
                const s = Math.max(0, x * u + y * w)
                return Math.hypot(x - s * u, y - s * w)
              }
              const distance = Math.min(project(-1, 0), project(Math.cos(angle), Math.sin(angle)))
              close(distance, layer.r - z)
              if (i > 0) assert.ok(distance >= p.layer(i - 1).r + d / 2 + packetGap - 1e-9)
            }
          }
        }
      }
    }
  }
})
