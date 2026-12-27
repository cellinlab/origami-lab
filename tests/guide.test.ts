import test from 'node:test'
import assert from 'node:assert/strict'
import { audit } from '../physics/pleat/audit.ts'
import { billSlope } from '../src/models/crane/pattern.ts'
import { guide, firstStop, front, back, aligned, compact, finish } from '../src/physics/guide.ts'
import {
  pleat,
  half,
  inner,
  rim,
  start,
  end,
  intercept,
  sectionExtent,
  rollStart,
  reach,
  reverse,
  flat,
  radius,
} from '../src/physics/pleat.ts'
import { guideMesh } from '../src/physics/pleatMesh.ts'
import {
  sample,
  billHeight,
  billStation,
  stationAt,
  lineEnd,
  beak,
  parallelLimit,
  stackRoom,
  edgeOffset,
  layers,
  gate,
  feedProbes,
} from '../src/physics/pleatProbe.ts'
import { pitch } from '../src/physics/rollProfile.ts'
const near = (a: number, b: number, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b)
const distance = (a: { x: number; v: number; u: number }, b: typeof a) =>
  Math.hypot(a.x - b.x, a.v - b.v, a.u - b.u)
test('continuous cross-section and metric bounds across all phases', () => {
  const log = audit()
  assert.ok(log.margin > half && log.pairs > 26e6 && log.boxes > 7000)
  for (const { lower, upper } of Object.values(log.limits)) {
    assert.ok(lower > 0.98 && upper < 1.02)
  }
})
test('the moving ruling grid tiles the full cut from the original tip to the back edge', () => {
  const mesh = guideMesh()
  assert.equal(finish, 488)
  assert.equal(mesh.count, 3072)
  assert.equal(mesh.faces.length, 3 * 6140)
  for (let k = 0; k <= compact; k++) {
    const g = guide(k)
    const row = (j: number) => g.material(mesh.rows[j].x, mesh.rows[j].y)
    let y0 = -54,
      y1 = -54
    for (const { l, r } of mesh.lines) {
      const a = row(l),
        b = row(r)
      assert.ok(a.y > y0 && b.y > y1)
      y0 = a.y
      y1 = b.y
      near(a.x, Math.abs(a.y))
      near(b.x, Math.min(63, 2 * rim - Math.abs(b.y)))
      if (Math.abs(mesh.rows[l].y) >= rollStart) {
        const { s, c } = g.sides[a.y < 0 ? 1 : 0]
        near(Math.abs(a.y) * c - s * a.x, Math.abs(b.y) * c - s * b.x)
      }
    }
    near(y0, rim)
  }
})
test('geometry joins without replacing paper labels at the changes in control', () => {
  for (const k of [
    firstStop,
    front,
    back,
    aligned,
    compact,
    compact + 56,
    compact + 112,
    compact + 140,
  ]) {
    const a = guide(k - 1e-8),
      b = guide(k + 1e-8)
    for (const x of [0, 2, 20, 57, 63]) {
      for (let j = -32; j <= 32; j++) {
        const y = (sectionExtent(x) * j) / 32
        for (const z of [-half, 0, half]) near(distance(a.at(x, y, z), b.at(x, y, z)), 0, 2e-6)
      }
    }
  }
  near(edgeOffset(front), 3.771772604)
  near(edgeOffset(back, -1), 4.605716405)
  near(edgeOffset(aligned), 25.61286215565)
})
test('a fixed material label stays at constant through-thickness distance on every knot', () => {
  for (let i = 0; i <= finish; i++) {
    const g = guide(i)
    for (const y of [
      0,
      1.36,
      reach,
      7,
      start,
      15.1,
      end,
      rollStart,
      reverse,
      flat,
      40,
      48,
      52.99,
    ]) {
      for (const sign of [-1, 1]) {
        const x = 53.04
        near(distance(g.at(x, y * sign, -half), g.at(x, y * sign, half)), 2 * half)
      }
    }
  }
})
test('feed is supplied by the free side. Bonding the layers forces extra surface compression', () => {
  const p = intercept - end + 1.7,
    eps = 1e-5
  for (const step of [0, 1, 14, 28, 56]) {
    const a = pleat(step),
      b = pleat(step, true),
      target = feedProbes(compact + step)
    const length = (f: typeof a) => {
      const v = f.at(p - eps, half),
        w = f.at(p + eps, half)
      return Math.hypot(v.v - w.v, v.u - w.u) / (2 * eps)
    }
    near(1 - length(a), target.free)
    near(1 - length(b), target.locked)
    near(b.at(51).u - a.at(51).u, target.slip)
    near(a.at(reverse).u, b.at(reverse).u)
  }
  near(feedProbes(finish).slip, Math.PI * pitch)
  near(feedProbes(finish).free, half / inner)
  assert.ok(feedProbes(finish).locked > 0.06)
})
test('root stack order holds over a window, while counting eight alone accepts a false positive', () => {
  const { left, right } = stackRoom()
  near(left, 56.81589507)
  near(right, 57.20639013)
  const expected = [4, 1, 2, 3, 6, 7, 8, 5]
  for (const x of [57.04, sample, 57.1]) {
    for (const h of [gate - 0.03, gate, gate + 0.03]) {
      const hits = layers(x, h)
      assert.deepEqual(
        hits.map((q) => q.sector),
        expected,
      )
      near(hits[0].v, -radius)
      near(hits[7].v, radius)
      near(hits[1].v - hits[0].v - 2 * half, 0.012)
    }
  }
  assert.deepEqual(
    layers(52, gate).map((q) => q.sector),
    [3, 1, 1, 2, 7, 8, 8, 6],
  )
  assert.equal(layers(right + 0.001, gate).length, 6)
})
test('parallel returns cannot supply the requested eight flat sectors at the nominal beak', () => {
  near(lineEnd, 3.2279971078673535)
  near(stationAt(lineEnd) * Math.tan(Math.PI / 16), lineEnd)
  assert.equal(layers(stationAt(lineEnd), lineEnd).length, 2)
  near(parallelLimit().distance, 21.15776551)
  near(parallelLimit().maxGauge, 0.07038393919)
  assert.ok(parallelLimit().distance > beak)
  assert.deepEqual(
    layers(billStation, billHeight).map((q) => q.sector),
    [3, 6],
  )
  for (let i = 0; i <= 100; i++) {
    const h = 0.1 + i * 0.03
    assert.equal(layers(beak - billSlope * h, h).length, 2)
  }
  for (let j = 0; j <= 20; j++) {
    const t = ((0.1 + 0.04 * j) * Math.PI) / 16
    for (let i = 0; i <= 20; i++) {
      const r = 6 + 0.4 * i
      assert.equal(layers(r * Math.cos(t), r * Math.sin(t)).length, 2)
    }
  }
})
