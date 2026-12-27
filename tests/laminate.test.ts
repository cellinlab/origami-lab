import test from 'node:test'
import assert from 'node:assert/strict'
import { loadSpace, loadSpaceSlip } from '../physics/warp/readReform.ts'
import { chart, laminated } from '../src/physics/laminate.ts'
import rows from '../src/physics/laminate.json' with { type: 'json' }
import { fieldAt, history, sourceAt } from '../src/physics/warp.ts'
import { h, trials } from '../src/physics/warpLaw.ts'
import { station, classify } from '../src/physics/warpLayers.ts'
import { spaceMesh } from '../src/physics/space.ts'
import { materialLine, skinGauges } from '../src/physics/warpProbe.ts'
const flow = loadSpace(true),
  stages = history(trials[1], flow, 'full', loadSpaceSlip(true, true))
const { abs, sin, cos, hypot } = Math
test('every angular solve balances the lumped transfer forces, pins the cuts and preserves order', () => {
  assert.throws(() => chart(stages[0], 0))
  assert.throws(() => chart(history(trials[1])[96]))
  for (const stage of stages) {
    const c = chart(stage)
    for (const r of [3, 3.001, 4.1, 12, 24.7, 62.99, 63]) {
      const { x, f, ks } = c.ring(r)
      assert.equal(f[0], 0)
      assert.equal(f.at(-1), 0)
      let previous = 0,
        weight = 0
      for (let j = 1; j < x.length; j++) {
        const len = (x[j] - x[j - 1]) * r
        const derivative = (f[j] - f[j - 1]) / len
        const flux = derivative + ks[j]
        if (j > 1)
          assert.ok(abs(flux - previous - ((weight + len) * f[j - 1]) / (2 * 0.9 ** 2)) < 1e-9)
        assert.ok(abs(flux) <= 1 / 0.06 + 1e-10)
        assert.ok(1 - (2 * h * abs(derivative)) / 3 > 0.58)
        previous = flux
        weight = len
      }
    }
  }
})
test('both sides of a sliding interface cover the same spatial chart with different original labels', () => {
  let separate = false
  for (const k of [0, 96, 216, 240, 264, 302, 324, 349, 408, 428, 468]) {
    const s = stages[k],
      plain = fieldAt(s)
    for (const z of [-h, -h / 3, h / 3, h]) {
      const m = laminated(s, Math.sign(z) as -1 | 1)
      const at = fieldAt(m)
      for (const t of [-0.785, -0.589, -0.392, -0.198, -0.001, 0.02, 0.201, 0.391, 0.593, 0.77]) {
        const p = { x: 21 * cos(t), y: 21 * sin(t), z }
        const original = sourceAt(m, p, true)
        const a = at(original),
          b = plain(sourceAt(s, p, false), false)
        assert.ok(hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-7)
        if (abs(z) < h) {
          const other = laminated(s, 0),
            q = sourceAt(other, p, true)
          const d = fieldAt(other)(q)
          assert.ok(hypot(a.x - d.x, a.y - d.y, a.z - d.z) < 1e-7)
          separate ||= hypot(q.x - original.x, q.y - original.y) > 0.01
        }
      }
    }
  }
  assert.ok(separate)
})
test('precrease needs a new seating map and the terminal order still matches on the full probe grid', () => {
  const lab = spaceMesh(flow),
    s = stages[264],
    m = laminated(s)
  const pre = station(lab, false)
  assert.equal(classify(pre, { ...m, seat: s.seat }, true).filter((q) => !q.match).length, 2)
  for (const i of [0, 30, 60])
    for (const odd of [false, true]) {
      const rays = station(lab, false, i, odd)
      for (const k of [264 + i, 384 - i])
        assert.ok(classify(rays, laminated(stages[k]), true).every((v) => v.match))
    }
  const end = classify(station(lab, true, 0, 'dense'), laminated(stages[468]), true)
  assert.ok(end.every((r) => r.match && r.gap > 0.0504))
  assert.equal(
    rows.reduce((n, a) => n + a.rays, 0),
    20042,
  )
  assert.ok(
    rows.every((row) => !row.wrong && row.margin > 0.59 && row.stats.every((s) => s.det > 0)),
  )
})
test('outer gauge relief is real within the model but both compression and extension still fail', () => {
  const gauge = skinGauges(stages[408])[2]
  const ratio =
    materialLine(laminated(stages[96]), gauge, true, 1024).total / hypot(gauge.dx, gauge.dy)
  assert.ok(abs(ratio - 1.17807943) < 1e-7)
  assert.ok(rows[324].stats[1].high > 1.36 && rows[468].stats[1].low < 0.55)
  for (const key of ['low', 'high'] as const) {
    const peak = (i: number) => Math.max(...rows.map((x) => abs(x.stats[i][key] - 1)))
    assert.ok(peak(1) < peak(0))
  }
})
