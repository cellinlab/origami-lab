import test from 'node:test'
import assert from 'node:assert/strict'
import { loadSpace, loadSpaceSlip } from '../physics/warp/readReform.ts'
import { coupling, stack, resolved, locate, plies } from '../src/physics/shearStack.ts'
import { laminated } from '../src/physics/laminate.ts'
import rows from '../src/physics/stack.json' with { type: 'json' }
import fine from '../src/physics/stackFine.json' with { type: 'json' }
import { fieldAt, history, sourceAt } from '../src/physics/warp.ts'
import { h, trials } from '../src/physics/warpLaw.ts'
import { station, classify } from '../src/physics/warpLayers.ts'
import { spaceMesh } from '../src/physics/space.ts'
import { materialLine, skinGauges, strain } from '../src/physics/warpProbe.ts'
const flow = loadSpace(true),
  stages = history(trials[1], flow, 'full', loadSpaceSlip(true, true))
const { abs, sin, cos, hypot } = Math
function near(x: number, y: number, tol = 1e-9) {
  assert.ok(abs(x - y) < tol, x + ' vs ' + y)
}
test('the transfer modes satisfy the original coupled equations and match axial forces at all junctions', () => {
  assert.throws(() => stack(stages[0], 2))
  assert.throws(() => resolved(stages[0], 0, stack(stages[0], 3)))
  for (const k of [0, 22, 96, 143, 193, 216, 231, 252, 264, 324, 390, 468])
    for (const n of [3, 7, 11, 15]) {
      const c = stack(stages[k], n),
        m = c.mid,
        dz = (2 * h) / n
      for (const r of [3, 13.35, 63]) {
        const a = c.ring(r)
        for (let l = -m; l <= m; l++) {
          near(a.knot(0, l), 0)
          near(a.knot(a.x.length - 1, l), 0)
          for (let j = 1; j < a.x.length; j++) {
            const d = a.d[j],
              z = dz * l
            const [u, v] = a.at(j, l, d)
            near(u, a.knot(j, l))
            if (j + 1 < a.x.length) {
              const [q, b] = a.at(j + 1, l, 0)
              near(q, u)
              near(v + z * a.ks[j], b + z * a.ks[j + 1])
            }
            // Check equilibrium in physical layers, without the cosine transform.
            const s = 0.46 * d,
              delta = 1e-6
            const f = (i: number) => a.at(j, i, s)[0]
            const second = (a.at(j, l, s + delta)[1] - a.at(j, l, s - delta)[1]) / (2 * delta)
            const shear =
              (coupling * (2 * f(l) - f(Math.max(-m, l - 1)) - f(Math.min(m, l + 1)))) / dz ** 2
            near(second, shear, 1e-7)
          }
        }
      }
    }
})
test('angular labels are ordered, map back to the sheet and meet across all fourteen sliding interfaces', () => {
  for (const s of stages) {
    const c = stack(s)
    assert.ok(1 - c.bound > 0.026 && rows[s.frame].margin >= 1 - c.bound)
    for (const r of [3, 12, 63]) {
      const a = c.ring(r)
      for (let j = 1; j < a.x.length; j++)
        for (const l of [-7, -4, 0, 5, 7]) {
          const [u, v] = a.at(j, l, a.d[j] * 0.76)
          assert.ok(abs(v) < c.bound + 1e-11 && Number.isFinite(u))
        }
    }
  }
  for (const k of [96, 216, 264, 324, 384, 408, 444, 468]) {
    const s = stages[k],
      c = stack(s)
    for (let i = -c.mid; i < c.mid; i++) {
      const a = resolved(s, i, c),
        b = resolved(s, i + 1, c)
      const A = fieldAt(a),
        B = fieldAt(b)
      for (const t of [-0.784, -0.592, -0.388, -0.193, 0.001, 0.2, 0.39, 0.59, 0.784]) {
        const p = { x: 21 * cos(t), y: 21 * sin(t), z: ((2 * i + 1) * h) / plies }
        const q = sourceAt(a, p, true),
          v = sourceAt(b, p, true)
        const x = A(q),
          y = B(v)
        assert.ok(hypot(x.x - y.x, x.y - y.y, x.z - y.z) < 1e-7)
        const label = c.relocate(p, i, true),
          back = c.relocate(label, i)
        near(hypot(back.x - p.x, back.y - p.y), 0)
      }
    }
  }
})
test('recomputing the highlighted paper coordinates reproduces the peak and the printed reading', () => {
  assert.equal(rows.length, 469)
  for (const group of [rows, fine])
    for (const v of group) {
      const s = stages[v.frame],
        c = stack(s)
      for (const key of ['short', 'long'] as const) {
        const peak = locate(s, v[key], c)
        if (!peak) {
          assert.equal(v[key === 'short' ? 'low' : 'high'], 1)
          continue
        }
        const map = fieldAt(resolved(s, peak.l, c))
        const d = strain(map, peak.mark, true, group === rows ? 1e-6 : 5e-7)
        near(d[key === 'short' ? 'low' : 'high'], v[key === 'short' ? 'low' : 'high'], 1e-6)
        near(hypot(d.mid.x - peak.world.x, d.mid.y - peak.world.y, d.mid.z - peak.world.z), 0)
      }
    }
  const line = skinGauges(stages[408])[2]
  near(
    materialLine(resolved(stages[96]), line, true, 1024).total / hypot(line.dx, line.dy),
    1.077638448,
    1e-8,
  )
  assert.ok(fine[2].high > 1.196 && fine[3].low < 0.688)
})
test('the precrease needs its own fit while the unchanged terminal geometry preserves the sixteen sectors', () => {
  const lab = spaceMesh(flow),
    s = stages[264],
    m = resolved(s)
  const pre = station(lab, false)
  assert.equal(
    classify(pre, { ...m, seat: laminated(s).seat }, true).filter((x) => !x.match).length,
    2,
  )
  for (const i of [0, 17, 42, 60])
    for (const odd of [false, true]) {
      const rays = station(lab, false, i, odd)
      for (const k of [264 + i, 384 - i])
        assert.ok(classify(rays, resolved(stages[k]), true).every((x) => x.match))
    }
  assert.ok(
    classify(station(lab, true, 0, 'dense'), resolved(stages[468]), true).every(
      (x) => x.match && x.gap > 0.0504,
    ),
  )
  assert.equal(
    rows.reduce((n, x) => n + x.rays, 0),
    20042,
  )
  assert.ok(rows.every((v) => v.det > 0 && v.wrong === 0))
})

test('the innermost layer on a cylindrical return has a finite stretch floor even with free tangential transport', () => {
  // Both skins of one layer receive the same angular transport factor.
  // Balance the tensile and compressive errors for the minimax choice.
  for (const n of [3, 7, 11, 15, 74]) {
    const inside = 0.06 - h,
      outside = inside + (2 * h) / n
    const peak = (s: number) => Math.max(abs(s * inside - 1), abs(s * outside - 1))
    const s = 2 / (inside + outside),
      bound = peak(s)
    near(bound, h / (n * inside + h))
    assert.ok(peak(s + 0.001) > bound && peak(s - 0.001) > bound)
    if (n === 15) near(bound, 1 / 11)
    assert.equal(bound > 0.02, n < 74)
  }
  near(materialLine(resolved(stages[324]), 5, true, 8192).peak, 1.096881343, 1e-8)
})
