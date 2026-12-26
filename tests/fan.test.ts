import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { hash, load } from '../physics/round/files.ts'
import { envelope } from '../physics/fan/bounds.ts'
import { progress } from '../physics/beak/check.ts'
import { correct } from '../src/physics/beak.ts'
import order from '../src/physics/order.json' with { type: 'json' }
import { events, signOver } from '../physics/fan/layers.ts'
import { materialTrace } from '../src/physics/trace.ts'
import { adjust } from '../src/physics/fan.ts'
import { follow, makeTrack, supports, trajectory } from '../src/physics/path.ts'
import { measure, type Sheet } from '../src/physics/body.ts'
import { refine, type Plan } from '../src/physics/round.ts'
import plans from '../src/physics/patches.json' with { type: 'json' }
import bounds from '../src/physics/envelopes.json' with { type: 'json' }
import rounds from '../src/physics/rounds.json' with { type: 'json' }
import beak from '../src/physics/beak.json' with { type: 'json' }
import reports from '../src/physics/fan.json' with { type: 'json' }

test('a fold can close farther between endpoints even with a fixed straight hinge', () => {
  const radial = (angle: number, r: number) =>
    new Vector3(0, r * Math.cos((angle * Math.PI) / 180), r * Math.sin((angle * Math.PI) / 180))
  const p = [new Vector3(), new Vector3(1, 0, 0), radial(0, 4), radial(120, -1)]
  const q = [p[0], p[1], radial(60, 1), radial(180, -4)]
  const base: Sheet = {
    count: 4,
    faces: [
      [0, 1, 2],
      [1, 0, 3],
    ],
    x: p,
    u: p,
    seed: p,
    d: p.map(() => new Vector3()),
  }
  const row = (arr: Vector3[]) => new Float64Array([...arr, ...base.d].flatMap((v) => v.toArray()))
  const bound = (r: Vector3[]) => envelope(makeTrack(base, [row(p), row(r)], 0)).peak
  const angle = (t: number) => {
    const u = p[2].clone().lerp(q[2], t),
      v = p[3].clone().lerp(q[3], t).negate()
    return (u.angleTo(v) * 180) / Math.PI
  }
  assert(Math.abs(angle(0) - 120) < 1e-9 && Math.abs(angle(1) - 120) < 1e-9)
  assert(Math.abs(bound(p) - 120) < 1e-9)
  const peak = bound(q)
  assert(angle(0.5) > 155)
  for (let i = 0; i <= 100; i++) assert(angle(i / 100) <= peak + 1e-9)
  assert.throws(() => bound([p[0], p[1], p[2].clone().negate(), p[3]]), /subdivision/)
})

test('layer events include paired interior roots and distinguish a near tangency', () => {
  const q = [0.1875, -1, 1]
  assert.deepEqual(
    events(q).sort((a, b) => a - b),
    [0.25, 0.75],
  )
  assert.equal(signOver(q, 0, 1), 0)
  assert.equal(signOver(q, 0.26, 0.74), -1)
  assert.equal(signOver(q, 0, 0.24), 1)
  assert.equal(signOver([0.25, -1, 1], 0, 1), 0)
  assert.equal(signOver([0.25 + 1e-7, -1, 1], 0, 1), 1)
})
for (const step of [9, 17] as const) {
  const payload = readFileSync('public/physics/fan-' + step + '.bin')
  const inflate = (data: Buffer) => Uint8Array.from(gunzipSync(data)).buffer
  const patch = inflate(payload)
  const raw = load(step)
  const prior = step === 9 ? raw : correct(raw, inflate(readFileSync('public/physics/beak.bin')))
  const data = reports.find((v) => v.step === step)!
  const previous = step === 9 ? rounds.find((v) => v.step === 9)! : beak[0]
  const plan = plans[step] as Plan
  const track = adjust(prior, step, patch)
  test('step ' + step + ' has a transient solid section missing at both keyframes', () => {
    const result = refine(track, plan)
    const motion = trajectory(result)
    const { mid, skin } = order.find((r) => r.step === step)!
    const { t, x, y, before, between, after } = skin.witness
    const times = [Math.floor(t), t, Math.ceil(t)]
    const observed = times.map((k) => {
      const u = k / (result.count - 1)
      const [a, b] = follow(result, step, u)
      return measure(motion.sample(u).p, motion.skin, a + x, b + y).cuts.length / 2
    })
    assert.deepEqual(
      observed,
      [before, between, after].map((v) => v.length / 2),
    )
    assert.deepEqual(observed, step === 9 ? [5, 6, 5] : [9, 8, 9])
    assert(mid.compared > 400000 && skin.compared > 1500000)
    assert.equal(mid.wrong + skin.wrong + mid.unknown + skin.unknown, 0)
    assert.deepEqual(mid.center.at(-1)?.tags, data.sample.end.center)
    assert.equal(skin.center.at(-1)!.faces.length / 2, step === 9 ? 6 : 8)
  })
  test('step ' + step + ' locates the sharpest edge separately from peak internal stretch', () => {
    const sheet = refine(track, plan).frame(0)
    const { bend, stretch, separation } = materialTrace(
      sheet,
      step,
      data.crease.edge,
      data.bulk.peakTet,
    )
    assert.equal(bend.nearest.first, step === 9 ? 4 : 8)
    assert.equal(stretch.nearest.first, step === 9 ? 4 : 12)
    assert.equal(separation.toFixed(2), step === 9 ? '5.86' : '92.73')
    assert.equal(stretch.nearest.distance.toFixed(2), step === 9 ? '4.36' : '0.15')
  })
  test('step ' + step + ' keeps the reference mesh, tracked corners and the section anchor', () => {
    assert.equal(hash(payload), data.fan.hash)
    assert.equal(hash(JSON.stringify(plan)), data.refinement.planHash)
    assert.equal(data.hash, previous.hash)
    assert.equal(track.pivot, prior.pivot)
    assert.equal(track.count, prior.count)
    assert.deepEqual(supports(track, step), supports(prior, step))
    const sheet = track.frame(track.pivot)
    assert.equal(sheet.faces, raw.frame(raw.pivot).faces)
    assert.equal(sheet.u, raw.frame(raw.pivot).u)
    for (const [i, p] of [...sheet.x, ...sheet.d].entries())
      assert.deepEqual(p.toArray(), Array.from(track.series[track.pivot].slice(i * 3, i * 3 + 3)))
    for (let k = 0; k < track.count; k++) {
      const t = k / (track.count - 1)
      assert.deepEqual(follow(track, step, t), follow(prior, step, t))
    }
    assert.throws(() => adjust(prior, step, patch.slice(0, -1)))
    assert.throws(() => adjust(prior, step === 9 ? 17 : 9, patch))
    const broken = patch.slice(0)
    new DataView(broken).setInt32(28, new DataView(broken).getInt32(24, true), true)
    assert.throws(() => adjust(prior, step, broken), /invalid fold node/)
  })
  test(
    'step ' + step + ' reduces the worst bend and stretch while still failing material acceptance',
    () => {
      const result = refine(track, plan)
      const bound = bounds.find((v) => v.step === step)!
      assert.equal(data.fan.hash, bound.hash)
      assert.equal(bound.after.curve.length, track.count - 1)
      assert(bound.after.peak < bound.before.peak)
      assert(bound.after.peak >= data.crease.angle - 1e-8)
      assert(data.crease.minimum > 1.9)
      assert(data.sweep.director < previous.sweep.director)
      assert(data.sweep.gauge[1] < previous.sweep.gauge[1])
      assert(data.sweep.gauge[0] >= 0.071 && Math.max(...data.sweep.strain) < 0.02)
      assert(data.bulk.max < previous.bulk.max && data.bulk.min > previous.bulk.min)
      assert(data.bulk.max > 2.9 && data.fan.wedge.peak > 2.9)
      assert(data.fan.wedge.jacobian[0] > 0)
      const s = data.sweep
      assert.equal(s.failed + s.uncertain + s.hinges + s.inverted + data.sample.wrong, 0)
      assert.deepEqual(data.sample.end.center, previous.sample.end.center)
      const motion = trajectory(result)
      assert.equal(s.boundary, motion.skin.length)
      assert.equal(
        measure(motion.sample(1).p, motion.skin, ...follow(result, step, 1)).cuts.length,
        step === 9 ? 12 : 16,
      )
      if (step === 17) {
        const report = progress(result, new Vector3().fromArray(data.goal))
        assert(report.turnMin > 0 && report.approachMin > 0)
        assert.deepEqual(data.headings, previous.headings)
        assert.deepEqual(data.beak?.after.curve, beak[0].beak.after.curve)
      }
    },
  )
}
