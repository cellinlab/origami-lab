import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { hash, load } from '../physics/round/files.ts'
import { normalConflict } from '../physics/fan/bounds.ts'
import { adjust } from '../src/physics/fan.ts'
import { correct } from '../src/physics/beak.ts'
import { refine, type Plan } from '../src/physics/round.ts'
import { directors } from '../src/physics/directors.ts'
import { throughRanges, fibers } from '../src/physics/fibers.ts'
import { trajectory, makeTrack } from '../src/physics/path.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
import prior from '../src/physics/join.json' with { type: 'json' }
import now from '../src/physics/directors.json' with { type: 'json' }
import originalOrder from '../src/physics/joinOrder.json' with { type: 'json' }
import order from '../src/physics/directorOrder.json' with { type: 'json' }
import plans from '../src/physics/patches.json' with { type: 'json' }

function patch(name: string, digest?: string) {
  const raw = readFileSync('public/physics/' + name + '.bin')
  if (digest) assert.equal(hash(raw), digest)
  return Uint8Array.from(gunzipSync(raw)).buffer
}
for (const step of [9, 17] as const) {
  const original = prior.find((r) => r.step === step)!
  const row = now.find((r) => r.step === step)!
  const probe = order.find((r) => r.step === step)!
  test('paired surface patch preserves the entire material sheet and time in step ' + step, () => {
    const base = step === 9 ? load(step) : correct(load(step), patch('beak'))
    const input = refine(
      adjust(base, step, patch('join-' + step, row.fan.hash)),
      plans[step] as Plan,
    )
    const bytes = patch('directors-' + step, row.directors.hash)
    assert.throws(() => directors(input, step === 9 ? 17 : 9, bytes), /invalid director/)
    assert.throws(() => directors(input, step, bytes.slice(0, 16)), /invalid director/)
    const changed = directors(input, step, bytes)
    new DataView(bytes).setInt32(16, 0x7fffffff, true)
    assert.throws(() => directors(input, step, bytes), /displacement/)
    assert.equal(changed.pivot, input.pivot)
    assert.equal(changed.count, input.count)
    assert.equal(changed.bands, input.bands)
    const sample = changed.frame(changed.pivot),
      n = sample.count
    assert.equal(sample.u, input.frame(input.pivot).u)
    assert.equal(sample.faces, input.frame(input.pivot).faces)
    for (const [i, v] of sample.d.entries()) {
      assert.deepEqual(
        v.toArray(),
        Array.from(changed.series[changed.pivot].subarray(3 * (n + i), 3 * (n + i + 1))),
      )
    }
    for (const [k, series] of changed.series.entries()) {
      assert.deepEqual(series.subarray(0, 3 * n), input.series[k].subarray(0, 3 * n))
      if (step === 17)
        for (const i of [57, 2090, 2197, 2194, 2191, 2039, 927, 926]) {
          const j = 3 * (n + i)
          assert.deepEqual(series.subarray(j, j + 3), input.series[k].subarray(j, j + 3))
        }
    }
    const report = fibers(changed.series, n)
    assert.deepEqual(report, row.directors.points)
    const before = throughRanges(input.series, n),
      after = throughRanges(changed.series, n)
    const { pairs } = probe
    const { conflict } = pairs
    const limit = gauge * (1 + screen)
    assert.equal(
      before.filter((r) => r.min > limit + 1e-9 && after[r.i].max < limit - 1e-9).length,
      pairs.cleared,
    )
    assert.ok(pairs.cleared > 500)
    assert.equal(pairs.worsened + pairs.newlyOver, 0)
    assert.ok(after.every((r, i) => r.max <= limit + 1e-9 || before[i].max > limit + 1e-9))
    assert.ok(conflict.ids.every((i) => after[i].min > limit))
    assert.equal(conflict.milli.length, conflict.ids.length)
    assert.ok(conflict.ids.every((i, k) => (conflict.milli[k] * gauge) / 1000 <= after[i].min))
    assert.equal(Math.max(...conflict.milli), Math.floor(1000 * conflict.ratio))
    const forced = new Set(conflict.ids)
    assert.ok(conflict.compressed.every((i) => forced.has(i)))
    assert.ok(conflict.compressed.length > 500 && report.always >= forced.size)
    assert.ok(conflict.ratio * gauge <= after[conflict.worst].min)
    const i = pairs.after.i
    assert.deepEqual(before[i], pairs.before)
    assert.deepEqual(after[i], pairs.after)
    const current = trajectory(changed),
      old = trajectory(input)
    for (const k of [0, 1.25, changed.pivot, changed.count - 1]) {
      const j = Math.min(Math.floor(k), changed.count - 2)
      const { p } = current.sample(k / (changed.count - 1)),
        prev = old.sample(k / (changed.count - 1)).p
      const d =
        2 *
        new Vector3()
          .fromArray(pairs.original[j])
          .lerp(new Vector3().fromArray(pairs.original[j + 1]), k - j)
          .length()
      assert.ok(Math.abs(prev[i].distanceTo(prev[n + i]) - d) < 1e-9)
      assert.ok(d > limit && p[i].distanceTo(p[n + i]) < limit)
    }
  })
  test(
    'step ' + step + ' has clear CCD and ordered probes but cannot pass material screening',
    () => {
      const { sweep: s, bulk } = row
      assert.equal(s.failed + s.uncertain + s.hinges + s.inverted, 0)
      assert.ok(s.tested > 300000000 && s.gauge[0] >= gauge)
      assert.ok(s.gauge[1] < original.sweep.gauge[1] && s.director < original.sweep.director)
      assert.deepEqual(s.strain, original.sweep.strain)
      assert.ok(bulk.max < original.bulk.max && bulk.min > original.bulk.min)
      assert.ok(bulk.high < original.bulk.high && row.fan.wedge.peak < original.fan.wedge.peak)
      assert.ok(bulk.max > 1 + screen && bulk.min < 1 - screen && s.gauge[1] > gauge * (1 + screen))
      const was = originalOrder.find((r) => r.step === step)!
      assert.deepEqual(probe.mid, was.mid)
      assert.deepEqual(probe.regions, was.regions)
      assert.equal(probe.skin.unknown + probe.skin.wrong + probe.mid.wrong + probe.mid.unknown, 0)
      assert.ok(probe.skin.missed > 0)
    },
  )
}

test('a right-angle crease forces at least sqrt(2) nominal gauge even if one face only shares a vertex', () => {
  const x = [
    new Vector3(),
    new Vector3(1, 0),
    new Vector3(0, 1),
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 1),
  ]
  const sheet = {
    count: x.length,
    x,
    faces: [
      [0, 1, 2],
      [0, 3, 4],
    ] as [number, number, number][],
    d: x,
    u: x,
    seed: x,
  }
  const track = makeTrack(
    sheet,
    [0, 1].map(() => Float64Array.from([...x, ...x].flatMap((v) => v.toArray()))),
    0,
  )
  const r = normalConflict(track, screen)
  assert.deepEqual(r.ids, [0])
  assert.deepEqual(r.compressed, [0])
  assert.ok(r.ratio <= Math.SQRT2 && r.ratio > Math.SQRT2 - 1e-8)
})
