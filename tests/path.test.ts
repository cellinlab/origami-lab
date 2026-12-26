import { available, strip } from '../src/physics/strip.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import paths from '../src/physics/paths.json' with { type: 'json' }
import { decode, measure, station } from '../src/physics/body.ts'
import { follow, trajectory, unpack, supports } from '../src/physics/path.ts'
import { minimumRatio } from '../physics/path/witness.ts'
test('two incident faces require the same vertical fibre to project onto both normals', () => {
  assert.equal(minimumRatio(1), 1)
  assert(Math.abs(minimumRatio(-0.5) - 2) < 1e-12)
  assert.equal(minimumRatio(-1), Infinity)
  assert.throws(() => minimumRatio(Number.NaN))
})
for (const step of [9, 17] as const) {
  const row = paths.find((r) => r.step === step)!
  const base = decode(
    Uint8Array.from(readFileSync('public/physics/body-' + step + '-b.bin')).buffer,
  )
  const bytes = readFileSync('public/physics/path-' + step + '.bin')
  const payload = Uint8Array.from(gunzipSync(bytes)).buffer
  const track = unpack(payload, base, step)
  const motion = trajectory(track)
  const spans = track.count - 1
  test('stationary corner error is not explained by a rigid placement in step ' + step, () => {
    const r = supports(track, step)
    assert.equal(Math.max(...r.travel).toFixed(2), step === 9 ? '9.71' : '7.22')
    assert.equal(r.lower.toFixed(2), step === 9 ? '1.94' : '2.34')
    for (const {
      pair: [i, j],
      min,
      max,
    } of r.spans) {
      for (let k = 0; k < spans; k++) {
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const pos = (index: number) =>
            new Vector3()
              .fromArray(track.series[k], 3 * index)
              .lerp(new Vector3().fromArray(track.series[k + 1], 3 * index), t)
          const length = pos(i).distanceTo(pos(j))
          assert(length >= min - 1e-10 && length <= max + 1e-10)
        }
      }
    }
  })
  test(
    'trajectory ' + step + ' preserves the end specimen and material identity in both directions',
    () => {
      assert.equal(createHash('sha256').update(bytes).digest('hex'), row.hash)
      assert.equal(track.pivot, row.pivot)
      assert.equal(track.count, row.count)
      assert.equal(track.frame(track.pivot), base)
      assert.deepEqual(follow(track, step, track.pivot / spans), station[step])
      for (let k = 0; k < spans; k++) {
        const u = 0.375
        const { p, u: uv } = motion.sample((k + u) / spans)
        assert.equal(uv, base.u)
        for (const index of [0, row.tip, 46, base.count - 1]) {
          const at = (i: number) =>
            new Vector3()
              .fromArray(track.series[k], 3 * i)
              .lerp(new Vector3().fromArray(track.series[k + 1], 3 * i), u)
          assert(
            at(index)
              .add(at(index + base.count))
              .distanceTo(p[index]) < 1e-10,
          )
          assert(
            at(index)
              .sub(at(index + base.count))
              .distanceTo(p[index + base.count]) < 1e-10,
          )
        }
      }
      assert(Math.abs(Math.max(...motion.travel) - row.travel) < 1e-9)
      assert.throws(() => motion.sample(-0.1))
      assert.throws(() => track.frame(track.count))
      assert.throws(() => unpack(payload.slice(0, -1), base, step))
      assert.throws(() => unpack(payload, base, step === 9 ? 17 : 9))
    },
  )
  test(
    'trajectory ' + step + ' distinguishes screening, section coverage, and material failure',
    () => {
      const { sweep, crease, sample } = row
      assert.equal(sweep.failed + sweep.uncertain + sweep.inverted + sweep.hinges, 0)
      assert(sweep.gauge[0] >= 0.071 && Math.max(...sweep.strain) < 0.02)
      assert(crease.minimum > 2 && crease.minimum <= crease.measured)
      assert(row.bulk.max > 2 && row.bulk.min < 0.98)
      assert.equal(sample.wrong + sample.fixedWrong, 0)
      assert.equal(sample.end.center.join(), step === 9 ? '1,1,1,1,-1,-1' : '1,1,2,2,-2,-2,-1,-1')
      const { p } = motion.sample(1)
      assert.equal(
        measure(p, motion.skin, ...follow(track, step, 1)).cuts.length,
        step === 9 ? 12 : 16,
      )
      if (step === 17) {
        assert.equal(sample.fixedEnd.covered, 0)
        assert(row.errors.end < row.errors.previous && row.errors.end < 2.31)
        const [, previous, end, , goal] = row.headings
        assert(previous.tip > 0 && end.tip < 0 && end.tip > goal.tip)
        assert(end.relative < goal.relative)
      } else assert(row.errors.start < 2 && row.errors.end < 1)
    },
  )
}

for (const row of paths) {
  test('finite radius strip at measured hinge in step ' + row.step, () => {
    const { u, faces } = decode(
      Uint8Array.from(readFileSync('public/physics/body-' + row.step + '-b.bin')).buffer,
    )
    const { width, h, map } = strip(row.crease.angle)
    const sides = available(faces, u, row.crease.edge)
    assert(Math.min(...sides) < width / 2)
    for (let i = 0; i <= 100; i++) {
      const t = i / 100
      let last = -Infinity
      for (let j = -60; j <= 60; j++) {
        const s = (j * width) / 100
        const a = map(s, -h / 2, t),
          b = map(s, h / 2, t)
        assert(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - h) < 1e-12)
        assert(Math.min(a.stretch, b.stretch) >= 0.98 && Math.max(a.stretch, b.stretch) <= 1.02)
        if (Math.abs(j) !== 50) {
          const c = map(s + 1e-6, h / 2, t)
          assert(Math.abs(Math.hypot(c.x - b.x, c.y - b.y) / 1e-6 - b.stretch) < 1e-7)
        }
        assert(a.x > last)
        last = a.x
      }
    }
  })
}
