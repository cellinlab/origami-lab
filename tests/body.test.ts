import { volumeStrain, bound } from '../physics/body/bulk.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import { bodyMotion, decode, distortion, measure, slice, station } from '../src/physics/body.ts'
import report from '../src/physics/body.json' with { type: 'json' }
import { layerCheck } from '../physics/body/layers.ts'

for (const step of [9, 17] as const) {
  const files = ['a', 'b'].map(
    (k) => Uint8Array.from(readFileSync('public/physics/body-' + step + '-' + k + '.bin')).buffer,
  )
  const [a, b] = files.map(decode)
  const motion = bodyMotion(a, b)
  const row = report.find((r) => r.step === step)!
  test('closed and consistently oriented step ' + step, () => {
    assert.deepEqual(
      files.map((f) => createHash('sha256').update(new Uint8Array(f)).digest('hex')),
      row.hash,
    )
    const edges = new Set<number>()
    for (const f of motion.skin)
      for (let i = 0; i < 3; i++) {
        const id = f[i] * motion.n * 2 + f[(i + 1) % 3]
        assert(!edges.has(id))
        edges.add(id)
      }
    for (const key of edges) {
      const n = motion.n * 2
      assert(edges.has((key % n) * n + Math.floor(key / n)))
    }
    assert.equal(2 * motion.n - edges.size / 2 + motion.skin.length, 2)
    for (const u of [a.u, b.u]) {
      let area = 0
      for (const [i, j, k] of a.faces) {
        const normal = u[j].clone().sub(u[i]).cross(u[k].clone().sub(u[i]))
        assert(normal.z > 0)
        area += normal.z * 0.5
      }
      assert(Math.abs(area - 22500) < 1e-7)
    }
  })
  test('measured section through the solid at step ' + step, () => {
    const [x, y] = station[step]
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const { p } = motion.sample(t)
      const section = measure(p, motion.skin, x, y)
      assert.equal(section.cuts.length, step === 9 ? 12 : 16)
      assert(Math.min(...section.gaps) > 0)
      if (t === 0 || t === 1) assert.deepEqual(section, row.probe[t])
      // Intersect the actual section triangles independently with the
      // measurement line. The union must coincide with the ray intervals.
      const cap = slice(p, motion, y)
      const pieces: number[][] = []
      for (let i = 0; i < cap.length; i += 9) {
        const hits: number[] = []
        for (let j = 0; j < 3; j++) {
          const v = i + 3 * j,
            w = i + 3 * ((j + 1) % 3)
          assert(Math.abs(cap[v + 1] - y) < 1e-12)
          if (cap[v] < x !== cap[w] < x)
            hits.push(cap[v + 2] + ((x - cap[v]) / (cap[w] - cap[v])) * (cap[w + 2] - cap[v + 2]))
        }
        if (hits.length) pieces.push([Math.max(...hits), Math.min(...hits)])
      }
      const merged: number[] = []
      for (const [hi, lo] of pieces.sort((a, b) => b[0] - a[0])) {
        const last = merged.at(-1)
        if (last != null && Math.abs(hi - last) < 1e-7) merged[merged.length - 1] = lo
        else merged.push(hi, lo)
      }
      assert.equal(merged.length, section.cuts.length)
      assert(merged.every((v, i) => Math.abs(v - section.cuts[i]) < 1e-7))
    }
    const layers = layerCheck(a, b, step)
    assert.deepEqual(layers, row.layers)
    for (const sample of layers) {
      assert.equal(sample.wrong, 0)
      assert(
        sample.matched > 0 &&
          sample.matched <= sample.complete &&
          sample.complete <= sample.covered,
      )
      assert.deepEqual(
        sample.center,
        step === 9 ? [1, 1, 1, 1, -1, -1] : [1, 1, 2, 2, -2, -2, -1, -1],
      )
    }
  })
  test('section stays measurable across playback at step ' + step, () => {
    const [x, y] = station[step]
    for (let k = 0; k <= 100; k++) {
      const { p } = motion.sample(k / 100)
      const section = measure(p, motion.skin, x, y)
      assert.equal(section.cuts.length, step === 9 ? 12 : 16)
      assert(section.gaps.every((gap) => gap > 0))
    }
  })
  test('physical limitations remain visible for step ' + step, () => {
    const s = row.sweep
    assert.equal(s.inverted + s.hinges + s.failed + s.uncertain, 0)
    assert(s.gauge[0] >= 0.071 && s.gauge[1] > 0.1)
    assert(s.jacobian[0] > 0 && s.jacobian[1] > 2)
    assert(Math.max(...s.strain) < 0.02)
    assert.deepEqual(a.u, b.u)
    const bulk = volumeStrain(a, b)
    assert(Math.abs(bulk.min - row.bulk.min) < 1e-8 && Math.abs(bulk.max - row.bulk.max) < 1e-8)
    assert(bulk.min > 0 && bulk.max > 1.02 && bulk.max === Math.max(...bulk.peaks))
    assert(row.travel > 0.1)
    let highest = 0
    for (const t of [0, 0.5, 1]) {
      const { p, u } = motion.sample(t)
      for (const face of motion.faces)
        for (const i of [0, motion.n]) {
          highest = Math.max(highest, distortion(p, u, face, i))
        }
    }
    assert(highest > 0.02 && highest <= Math.max(1 - s.skin[0], s.skin[1] - 1) + 1e-7)
    assert.throws(() => motion.sample(1.01))
    assert.throws(() => decode(files[0].slice(0, 180)))
  })
}
test('surface stretch is invariant to pose and detects anisotropy', () => {
  const u = [new Vector3(0, 0, 0), new Vector3(2, 0, 0), new Vector3(2, 1, 0)]
  const p = u.map((v) => v.clone().applyAxisAngle(new Vector3(1, 0, 0), 1))
  assert(distortion(p, u, [0, 1, 2], 0) < 1e-10)
  p.forEach((v) => {
    v.x *= 1.5
  })
  assert(Math.abs(distortion(p, u, [0, 1, 2], 0) - 0.5) < 1e-10)
})

test('interior material compression during a linear blend of rotations', () => {
  const p: [Vector3, Vector3, Vector3] = [
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
  ]
  const [low, high] = bound(p, [p[1], new Vector3(-1, 0, 0), p[2]])
  assert(Math.abs(high - 1) < 1e-10)
  assert(Math.abs(low - Math.SQRT1_2) < 1e-7)
  assert.throws(() => bound(p, [p[0].clone().negate(), p[1].clone().negate(), p[2]]))
  const shear = bound(p, [p[0], p[1], new Vector3(1, 0, 1)])
  assert(Math.abs(shear[1] - (1 + Math.sqrt(5)) * 0.5) < 1e-8)
  assert(Math.abs(shear[0] - (Math.sqrt(5) - 1) * 0.5) < 1e-8)
})
