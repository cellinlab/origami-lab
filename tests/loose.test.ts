import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { looseMesh } from '../src/physics/looseMesh.ts'
import { sequenceMesh } from '../src/physics/sequenceMesh.ts'
import { assembly } from '../src/physics/sequence.ts'
import { readMarks } from '../src/physics/spineProbe.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
import {
  broad,
  broadIndex,
  broadSteps,
  flankEnd,
  overAt,
  layerWindows,
  tightenBounds,
  rejoin,
  returnReading,
  sweepBounds,
  edgeLimit,
  profile,
} from '../src/physics/loose.ts'
const source = sequenceMesh()
const h = gauge / 2
const close = (a: number, b: number, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b)
test('the wide branch preserves the material and rejoins the exact compressed surface before step 11', () => {
  const mesh = looseMesh(source)
  assert.equal(mesh.count, 95310)
  assert.equal(mesh.faces.length, 190616 * 3)
  for (const [k, j] of [
    [0, 0],
    [mesh.steps, broadSteps],
  ]) {
    const previous = source.first.frame(j),
      now = mesh.frame(k)
    assert.deepEqual(now.subarray(0, previous.length), previous)
    const nominal = assembly(j).at
    const next = broad(k).at
    for (const { x, y, z } of mesh.rows) {
      const p = nominal(x, y, z)
      const [a, b, u] = next(x, y, z)
      close(a, p.a)
      close(b, p.b)
      close(u, p.z)
    }
  }
  const indices = Array.from({ length: rejoin + 1 }, (_, i) => broadIndex(i))
  assert.equal(new Set(indices).size, mesh.steps + 1)
  for (let i = 1; i < indices.length; i++) assert.equal(Math.abs(indices[i] - indices[i - 1]), 1)
  assert.equal(indices[48], indices[96])
  assert.equal(indices[120], indices[168])
  assert.throws(() => mesh.frame(mesh.steps + 1))
  assert.throws(() => broadIndex(-1))
  assert.throws(() => broadIndex(rejoin + 0.5))
})
test('the two skin marks follow the full turn without stretching through the screen until tightening', () => {
  for (let i = 0; i <= flankEnd; i++) {
    const v = returnReading(i)
    const q = readMarks(v.at)
    close(q.extension, v.frontStrain)
    close(q.compression, v.frontStrain)
    assert(v.maxStrain < screen)
  }
  assert(returnReading(96, true).frontStrain > 0.845)
  assert.deepEqual(overAt, [170, 175])
  assert(returnReading(169).centerStrain < screen)
  assert(returnReading(170).centerStrain > screen)
  assert(readMarks(returnReading(174).at).extension < screen)
  assert(readMarks(returnReading(175).at).extension > screen)
  close(returnReading(rejoin).frontStrain, returnReading(96, true).frontStrain)
  for (let k = 24; k <= rejoin; k += 3) {
    const [low, high] = profile(returnReading(k).at)
    low.forEach(([x, y], i) => close(Math.hypot(high[i][0] - x, high[i][1] - y), gauge))
  }
})
test('the analytical cylinder bounds include all thicknesses and interpolation between poses', () => {
  const bounds = sweepBounds()
  for (const { min, max, wall } of bounds)
    assert(min > 1 - screen && max < 1 + screen && wall > 0.9978)
  const theta = Math.PI / 8,
    c = Math.cos(theta),
    s = Math.sin(theta)
  for (let k = 0; k < broadSteps; k++) {
    const a = broad(k),
      b = broad(k + 1)
    const stage = k < 24 ? 0 : 1
    const sign = k >= 48 ? -1 : 1
    for (const f of [0.01, 0.2, 0.5, 0.995]) {
      const pos = (p: ReturnType<typeof broad>, u: number, z: number) => {
        if (!stage) return new Vector3(...p.at(42, a.mid + a.w0 * f + u, z))
        const d = (sign > 0 ? a.start : a.far) + a.w * f + u
        return new Vector3(...p.at(42 * c - d * s, sign * (42 * s + d * c), z))
      }
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const at = (u: number, z: number) => pos(a, u, z).lerp(pos(b, u, z), t)
        const depth = at(0, h).sub(at(0, -h)).divideScalar(gauge)
        assert(depth.length() >= bounds[stage].wall - 1e-10)
        for (const z of [-h, 0, h]) {
          const tan = at(1e-5, z).sub(at(-1e-5, z)).divideScalar(2e-5)
          const mean = (depth.lengthSq() + tan.lengthSq()) * 0.5
          const spread = 0.5 * Math.hypot(depth.lengthSq() - tan.lengthSq(), 2 * depth.dot(tan))
          assert(Math.sqrt(mean - spread) > bounds[stage].min - 1e-8)
          assert(Math.sqrt(mean + spread) < bounds[stage].max + 1e-8)
        }
      }
    }
  }
})
test('the projected front edge stays offset while both bends are broad', () => {
  const { radius, worse, either } = edgeLimit()
  close(radius, 1.775)
  assert(worse > 5.15 && either > 3.03)
  const frame = returnReading(96)
  close(frame.lateral, 6.248004755858)
  close(new Vector3(...frame.edge).distanceTo(new Vector3(...frame.foot)), frame.lateral)
  const tight = returnReading(96, true)
  close(tight.lateral, 0.55282313786)
  let previous = Infinity
  for (let i = flankEnd; i <= rejoin; i++) {
    const v = returnReading(i)
    assert(v.lateral < previous)
    previous = v.lateral
  }
})

test('even a material line changing bends during tightening keeps its interpolated length bound', () => {
  const detail = tightenBounds()
  assert(detail.min > 0.153 && detail.wall > 0.9979 && detail.max < 1.846)
  assert(tightenBounds(48).wall < 0.97)
  for (let k = broadSteps; k < broadIndex(rejoin); k++) {
    const a = broad(k),
      b = broad(k + 1)
    for (let i = 0; i < 80; i++) {
      const phi = (Math.PI * i) / 158 - Math.PI / 4
      const y = 3.3 * Math.sin(phi),
        x = 3.3 * Math.cos(phi)
      const wall = (p: typeof a) =>
        new Vector3(...p.at(x, y, h)).sub(new Vector3(...p.at(x, y, -h)))
      assert(wall(a).lerp(wall(b), 0.5).length() / gauge >= detail.wall - 1e-10)
    }
  }
})

test('the displayed inspection planes coincide with 3 then 4 measured layers over the whole take-up', () => {
  assert.equal(layerWindows(72), null)
  assert.equal(layerWindows(96)!.windows.length, 3)
  for (let frame = flankEnd; frame <= rejoin; frame++) {
    const { windows, gap } = layerWindows(frame)!
    assert.equal(windows.length, 4)
    const rect = windows[0].map((p) => new Vector3(...p))
    close(rect[0].distanceTo(rect[1]), 14)
    close(rect[1].distanceTo(rect[2]), 4)
    let smallest = Infinity
    for (let i = 1; i < windows.length; i++)
      for (let j = 0; j < 5; j++) {
        const p = new Vector3(...windows[i][j])
        const prev = new Vector3(...windows[i - 1][j])
        assert(p.z > prev.z)
        smallest = Math.min(smallest, p.distanceTo(prev) - gauge)
      }
    close(smallest, gap)
  }
  close(layerWindows(96)!.gap, 3.589)
  close(layerWindows(rejoin)!.gap, 0.013)
})
