import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3, Triangle } from 'three'
import { hash, load } from '../physics/round/files.ts'
import { hingeRange } from '../physics/fan/bounds.ts'
import { adjust } from '../src/physics/fan.ts'
import { correct } from '../src/physics/beak.ts'
import { refine, type Plan } from '../src/physics/round.ts'
import { fibers } from '../src/physics/fibers.ts'
import fan from '../src/physics/fan.json' with { type: 'json' }
import join from '../src/physics/join.json' with { type: 'json' }
import joint from '../src/physics/joint.json' with { type: 'json' }
import layers from '../src/physics/joinOrder.json' with { type: 'json' }
import plans from '../src/physics/patches.json' with { type: 'json' }
import hist from '../src/physics/history.json' with { type: 'json' }

function patch(name: string, digest?: string) {
  const data = readFileSync('public/physics/' + name + '.bin')
  if (digest) assert.equal(hash(data), digest)
  return Uint8Array.from(gunzipSync(data)).buffer
}
for (const step of [9, 17] as const) {
  const previous = fan.find((r) => r.step === step)!
  const now = join.find((r) => r.step === step)!
  const { original, before, after } = joint.find((r) => r.step === step)!
  const row = hist.find((r) => r.step === step)!
  test('same material panel improves across every interval of step ' + step, () => {
    const source = step === 9 ? load(step) : correct(load(step), patch('beak'))
    const [a, b] = [previous, now].map((r, i) =>
      adjust(source, step, patch((i ? 'join-' : 'fan-') + step, r.fan.hash)),
    )
    const first = a.frame(0),
      next = b.frame(0)
    assert.deepEqual(first.u, next.u)
    assert.deepEqual(first.seed, next.seed)
    assert.deepEqual(first.faces, next.faces)
    assert.equal(a.count, b.count)
    assert.equal(a.pivot, b.pivot)
    for (const [k, x] of a.series.entries()) {
      for (const id of [10, 30, 64, 126, 46]) {
        const j = 3 * id
        assert.deepEqual(b.series[k].slice(j, j + 3), x.slice(j, j + 3))
      }
    }
    const [old, updated] = [a, b].map((m) => refine(m, plans[step] as Plan))
    const { min, max, ranges } = hingeRange(updated, row.faces)
    assert.equal(min, after.min)
    assert.equal(max, after.max)
    assert.ok(max < before.min && before.min <= row.forced + 1e-7)
    assert.notDeepEqual(after.edge, row.edge)
    assert.ok(after.forced > max)
    for (const [k, x] of old.series.entries()) {
      assert.deepEqual(
        original[k],
        row.ids.flatMap((id) => Array.from(x.subarray(id * 3, id * 3 + 3))),
      )
      if (!k) continue
      for (const t of [0, 0.19, 0.5, 0.78, 1]) {
        const at = (id: number) =>
          new Vector3()
            .fromArray(updated.series[k - 1], id * 3)
            .lerp(new Vector3().fromArray(updated.series[k], id * 3), t)
        const [u, v] = row.faces.map(([i, j, l]) =>
          Triangle.getNormal(at(i), at(j), at(l), new Vector3()),
        )
        const angle = (u.angleTo(v) * 180) / Math.PI
        assert.ok(angle >= ranges[k - 1].min && angle <= ranges[k - 1].max)
      }
    }
    assert.deepEqual(fibers(updated.series, updated.frame(0).count), after.points)
  })
  test(
    'step ' + step + ' passes the contact and order checks and still fails the material screen',
    () => {
      const { sweep: s, bulk } = now
      assert.equal(now.count, step === 9 ? 121 : 127)
      assert.equal(s.failed + s.uncertain + s.hinges + s.inverted, 0)
      assert.ok(s.tested > 300000000 && s.gauge[0] >= 0.071 && Math.max(...s.strain) < 0.02)
      assert.equal(now.sample.wrong, 0)
      const r = layers.find((entry) => entry.step === step)!
      for (const layer of [r.mid, r.skin]) {
        assert.equal(layer.wrong + layer.unknown, 0)
        assert.ok(layer.witness && layer.missed > 0)
      }
      assert.ok(
        s.skin[0] >= previous.sweep.skin[0] - 1e-9 && s.skin[1] <= previous.sweep.skin[1] + 1e-9,
      )
      assert.ok(bulk.max < previous.bulk.max && now.fan.wedge.peak < previous.fan.wedge.peak)
      assert.ok(s.gauge[1] < previous.sweep.gauge[1])
      assert.ok(after.points.peak.max < before.points.peak.max)
      assert.ok(after.points.fixed.min > 0.071 * 1.02 && bulk.max > 1.02 && bulk.min < 0.98)
      assert.deepEqual(now.errors, previous.errors)
    },
  )
}
