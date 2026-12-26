import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { rigidPatch } from '../src/physics/panel.ts'
import { gauge } from '../src/physics/prefold.ts'
import { diskLimit, repairEnvelope, smoothLimit } from '../physics/fan/smooth.ts'

const patch = [new Vector3(), new Vector3(0.1, 0), new Vector3(0.1, 0.1), new Vector3(0, 0.1)]
const weights = [7, 2, 4, 3]
test('the polar fit recovers an entire rigid piece through its thickness', () => {
  const axis = new Vector3(1, 2, 3).normalize()
  for (const angle of [0, 0.5, 2, Math.PI]) {
    const map = (p: Vector3) =>
      p
        .clone()
        .applyAxisAngle(axis, angle)
        .add(new Vector3(5, 4, -2))
    const q = patch.map(map)
    const r = rigidPatch(patch, q, weights)
    assert.ok(r.move < 1e-10)
    for (const v of patch)
      for (const z of [-gauge / 2, gauge / 2]) {
        const u = v.clone().setZ(z)
        assert.ok(map(u).distanceTo(r.map(u)) < 1e-10)
      }
    assert.equal(smoothLimit(patch, [q, q]), null)
    assert.equal(diskLimit(patch, [q, q]).move, 0)
  }
})

test('chord test requires an intact neighborhood and tetrahedron test needs a nonzero signed volume', () => {
  const q = patch.map((v) => v.clone().multiplyScalar(0.5))
  assert.ok(diskLimit(patch, [q, q]).move > 0.03)
  const rim = [0, 0.1].map((x) => new Vector3(x, 150 / Math.SQRT2 - x))
  const shorter = rim.map((v) => v.clone().multiplyScalar(0.5))
  assert.equal(diskLimit(rim, [shorter, shorter]).move, 0)
  assert.throws(() => diskLimit(patch, []), /incomplete/)
  const bend = (z: number) => patch.map((v, i) => v.clone().setZ(i === 2 ? z : 0))
  assert.ok(smoothLimit(patch, [bend(0.1), bend(0.2)])!.move > 0.01)
  assert.equal(smoothLimit(patch, [bend(0.1), bend(-0.2)]), null)
})

test('a lost rank between two rigid endpoints blocks the repair', () => {
  const flipped = patch.map((p) => p.clone().setX(-p.x))
  assert.throws(() => repairEnvelope(patch, [patch, flipped], weights), /motion|rank/)
  assert.throws(() => rigidPatch(patch, patch, [1, 1, 1, 0]), /weights/)
})
