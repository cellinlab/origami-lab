import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { hash, load } from '../physics/round/files.ts'
import { arcCoefficients, refine, shape, type Plan } from '../src/physics/round.ts'
import type { Sheet } from '../src/physics/body.ts'
import { follow, trajectory, supports } from '../src/physics/path.ts'
import { measure } from '../src/physics/body.ts'
import plans from '../src/physics/patches.json' with { type: 'json' }
import rounds from '../src/physics/rounds.json' with { type: 'json' }
import paths from '../src/physics/paths.json' with { type: 'json' }
import { wedgeCheck } from '../physics/round/wedge.ts'
import { makeTrack } from '../src/physics/path.ts'

test('tangent arc agrees with a cylinder on two unstrained half planes and is flat at zero', () => {
  const u = [new Vector3(-2, 0), new Vector3(2, 0), new Vector3(0, 2), new Vector3(0, -2)]
  const width = 0.3
  for (const phi of [0, 1e-10, 0.15, -0.13]) {
    const x = u.map((v) => new Vector3(v.x, v.y * Math.cos(phi), Math.abs(v.y) * Math.sin(phi)))
    const sheet: Sheet = {
      count: 4,
      u,
      x,
      faces: [
        [0, 1, 2],
        [1, 0, 3],
      ],
      seed: u,
      d: u.map(() => new Vector3(0, 0, 0.04)),
    }
    const result = shape(sheet, { bends: [[0, 1, width]], inset: [] }).apply(sheet)
    for (let i = 0; i < 7; i++) {
      const p = result.x[i + 4]
      if (Math.abs(phi) < 1e-8) assert(p.distanceTo(result.u[i + 4]) < 1e-9)
      else {
        const center = new Vector3(0, 0, width / Math.sin(phi))
        assert(Math.abs(p.distanceTo(center) - Math.abs(width / Math.tan(phi))) < 1e-12)
        if (i === 0 || i === 6)
          assert(
            Math.abs(
              p
                .clone()
                .sub(center)
                .dot(x[i === 0 ? 2 : 3]),
            ) < 1e-12,
          )
      }
    }
    for (const z of [-1, 1]) {
      const [s, h] = arcCoefficients(z, phi)
      assert(Math.abs(s - z) < 1e-12 && Math.abs(h - 1) < 1e-12)
    }
    assert.throws(() => shape(sheet, { bends: [[0, 1, width]], inset: [[0, 0.1]] }), /overlap/)
    assert.throws(() => shape(sheet, { bends: [[0, 1, 2]], inset: [] }), /tangent/)
  }
})

for (const step of [9, 17] as const) {
  test(
    'refined motion ' +
      step +
      ' preserves the material disk, closed skin, support drift and measured layers',
    () => {
      const plan = plans[step] as Plan
      const original = load(step)
      const row = rounds.find((p) => p.step === step)!
      const old = paths.find((p) => p.step === step)!
      const r = row.refinement
      assert.equal(r.planHash, hash(JSON.stringify(plan)))
      assert.equal(row.hash, old.hash)
      assert.equal(r.insets, plan.inset.length)
      assert.equal(r.bends, plan.bends.length)
      const track = refine(original, plan)
      const motion = trajectory(track)
      const { count: n, faces, u } = track.frame(track.pivot)
      assert.equal(n, original.frame(original.pivot).count + 3 * r.insets + 7 * r.bends)
      assert.equal(track.bands.length, r.bends * 12)
      assert.equal(row.sweep.tetrahedra, faces.length * 3)
      assert.equal(row.sweep.boundary, motion.skin.length)
      const edges = new Set<number>()
      for (const f of motion.skin) {
        for (let i = 0; i < 3; i++) {
          const key = f[i] * n * 2 + f[(i + 1) % 3]
          assert(!edges.has(key))
          edges.add(key)
        }
      }
      assert.equal(n * 2 - edges.size / 2 + motion.skin.length, 2)
      for (const key of edges)
        assert(edges.has((key % (2 * n)) * (2 * n) + Math.floor(key / (2 * n))))
      let area = 0
      for (const [i, j, k] of faces) {
        const z = u[j].clone().sub(u[i]).cross(u[k].clone().sub(u[i])).z
        assert(z > 0)
        area += z / 2
      }
      assert(Math.abs(area - 22500) < 1e-7)
      assert.deepEqual(supports(track, step), supports(original, step))
      assert.deepEqual(row.crease.edge, old.crease.edge)
      for (const [k, frame] of original.series.entries()) {
        const m = frame.length / 2
        for (let offset = 0; offset < 2; offset++) {
          const first = offset * n * 3
          assert(
            frame
              .subarray(offset * m, offset * m + m)
              .every((value, i) => track.series[k][first + i] === value),
          )
        }
      }
      const point = follow(track, step, 1)
      const sample = motion.sample(1)
      assert.equal(measure(sample.p, motion.skin, ...point).cuts.length, step === 9 ? 12 : 16)
      assert.equal(row.sample.wrong + row.sample.fixedWrong, 0)
      assert.equal(row.sample.end.center.join(), old.sample.end.center.join())
      assert.equal(
        row.sweep.failed + row.sweep.hinges + row.sweep.inverted + row.sweep.uncertain,
        0,
      )
      assert(row.sweep.gauge[0] >= 0.071 && Math.max(...row.sweep.strain) < 0.02)
      assert.equal(r.high.length, track.count)
      assert(r.high.every(([before, after]) => before > after && after > 0))
      for (const [j, v] of r.risk.after.entries()) {
        assert(v < r.risk.before[j])
        if (j > 0) assert(v <= r.risk.after[j - 1])
      }
      assert(r.risk.after[2] >= row.bulk.high - 1e-9 && row.bulk.high < old.bulk.high * 0.3)
      assert(row.bulk.max > 2 && row.bulk.min < 0.1)
      assert(row.bulk.max <= old.bulk.max + 1e-9 && row.bulk.min >= old.bulk.min - 1e-9)
    },
  )
}

test('wedge bounds cover an inversion between two positive determinant endpoints', () => {
  const u = [new Vector3(0, 0), new Vector3(1, 0), new Vector3(0, 1)]
  const d = u.map(() => new Vector3(0, 0, 0.0355))
  const base: Sheet = { x: u, d, count: 3, faces: [[0, 1, 2]], u, seed: u }
  const row = (x: Vector3[]) => new Float64Array([...x, ...d].flatMap((v) => v.toArray()))
  const identity = wedgeCheck(makeTrack(base, [row(u), row(u)], 0))
  assert.deepEqual(identity.jacobian, [1, 1])
  assert.equal(identity.peak, 1)
  // In-plane factors 1-4t and 1-2t give J(0)=1, J(1)=3,
  // and J(3/8)=-1/8. A frame-only check would miss this.
  const flipped = u.map((v) => new Vector3(-3 * v.x, -v.y))
  const bad = wedgeCheck(makeTrack(base, [row(u), row(flipped)], 0))
  assert(bad.jacobian[0] <= -0.125)
  assert.equal(bad.jacobian[1], 3)
  assert.equal(bad.peak, 3)
})
