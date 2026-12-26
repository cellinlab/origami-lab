import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { hash, load } from '../physics/round/files.ts'
import { correct, start } from '../src/physics/beak.ts'
import { supports, trajectory, follow } from '../src/physics/path.ts'
import { measure } from '../src/physics/body.ts'
import { refine, type Plan } from '../src/physics/round.ts'
import plans from '../src/physics/patches.json' with { type: 'json' }
import rounds from '../src/physics/rounds.json' with { type: 'json' }
import results from '../src/physics/beak.json' with { type: 'json' }
import { progress } from '../physics/beak/check.ts'

const row = results[0],
  previous = rounds.find((r) => r.step === 17)!
const payload = readFileSync('public/physics/beak.bin')
const patch = Uint8Array.from(gunzipSync(payload)).buffer
const original = load(17)
const plan = plans[17] as Plan
const updated = correct(original, patch)

test('beak deltas preserve the original prefix, material disk and pivot', () => {
  assert.equal(hash(payload), row.beak.hash)
  assert.equal(row.refinement.planHash, hash(JSON.stringify(plan)))
  assert.equal(row.hash, previous.hash)
  assert.equal(row.count, original.count)
  assert.equal(row.pivot, original.pivot)
  assert.equal(original.count - start, 48)
  for (let k = 0; k < start; k++) assert.equal(updated.series[k], original.series[k])
  assert.equal(updated.frame(126).faces, original.frame(0).faces)
  assert.equal(updated.frame(126).u, original.frame(0).u)
  assert.throws(() => correct(original, patch.slice(0, -4)))
  const damaged = patch.slice(0)
  new DataView(damaged).setUint32(4, 9, true)
  assert.throws(() => correct(original, damaged))
  assert.throws(() => correct(load(9), patch))
})

test('beak and neck turn consistently while the tip approaches between frames', () => {
  const goal = new Vector3().fromArray(row.goal)
  const before = progress(refine(original, plan), goal)
  const after = progress(refine(updated, plan), goal)
  for (const [data, stored] of [
    [before, row.beak.before],
    [after, row.beak.after],
  ] as const) {
    assert.equal(data.worst, stored.worst)
    for (const key of ['turnMin', 'approachMin', 'retreat', 'back'] as const)
      assert(Math.abs(data[key] - stored[key]) < 1e-8)
    data.curve.forEach((v, i) =>
      v.forEach((z, j) => assert(Math.abs(z - stored.curve[i][j]) < 1e-8)),
    )
  }
  assert(before.back > 3.7 && before.retreat > 0.6)
  assert(before.turnMin < 0 && before.approachMin < 0)
  assert.equal(after.back + after.retreat, 0)
  assert(after.turnMin > 0 && after.approachMin > 0)
  assert(row.errors.end < previous.errors.end && row.errors.end > 1.9)
  assert(row.headings[2].relative > previous.headings[2].relative)
  assert(row.headings[4].relative - row.headings[2].relative > 23)
})

test('refined tip preserves a measured eight-layer section but fails the material screen', () => {
  const track = refine(updated, plan)
  const motion = trajectory(track)
  const sweep = row.sweep
  assert.equal(motion.skin.length, sweep.boundary)
  assert.equal(sweep.failed + sweep.uncertain + sweep.hinges + sweep.inverted + row.sample.wrong, 0)
  assert(sweep.gauge[0] >= 0.071 && Math.max(...sweep.strain) < 0.02)
  assert(row.bulk.max < previous.bulk.max && row.bulk.min > previous.bulk.min)
  assert(row.beak.wedge.jacobian[0] > 0 && row.beak.wedge.peak > 3)
  assert(row.bulk.max > 3.6 && sweep.skin[0] < 0.3)
  assert(row.refinement.risk.after[2] > previous.refinement.risk.after[2])
  const r = supports(track, 17)
  assert(Math.max(...r.travel) > 7 && r.lower > 2.3)
  assert.deepEqual(row.sample.end.center, [1, 1, 2, 2, -2, -2, -1, -1])
  assert.equal(measure(motion.sample(1).p, motion.skin, ...follow(track, 17, 1)).cuts.length, 16)
})
