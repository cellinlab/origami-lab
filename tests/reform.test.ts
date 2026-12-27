import test from 'node:test'
import assert from 'node:assert/strict'
import { loadFlow } from '../physics/warp/readReform.ts'
import { history, fieldAt } from '../src/physics/warp.ts'
import { h, trials } from '../src/physics/warpLaw.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { middleChord, materialLine, strain } from '../src/physics/warpProbe.ts'
import { station, classify } from '../src/physics/warpLayers.ts'
import { gauge } from '../src/physics/prefold.ts'
import { base } from '../src/physics/feed.ts'
import { assembly } from '../src/physics/sequence.ts'
import { planes } from '../src/physics/reform.ts'

const flow = loadFlow()
const stages = history(trials[1], flow)
const near = (a: number, b: number, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`)

test('feed and 72 µm straight packet share a chart on both skins and release back to it', () => {
  const at = assembly(168).at
  for (const [i, p] of flow.slip.q.entries()) {
    if (i % 11 !== 0) continue
    // The reference sleeve is 71 µm. Its through-lines are affine.
    // Evaluate the same lines at ±36 µm without changing that control.
    const mid = base(p, 0)
    for (const z of [-h, 0, h]) {
      const q = base(p, (Math.sign(z) * gauge) / 2)
      const b = at(p.x, p.y, z)
      for (const axis of ['a', 'b', 'z'] as const)
        near(mid[axis] + ((q[axis] - mid[axis]) * 2 * h) / gauge, b[axis])
    }
    for (const t of [0.1, 0.5, 1]) {
      const src = flow.slip.materialAt(p, t),
        out = flow.slip.trace(src, t)
      near(out.x, p.x)
      near(out.y, p.y)
    }
  }
  for (const i of [264, 271, 302, 323]) {
    const p = { x: 19, y: 2.5, z: h }
    assert.deepEqual(fieldAt(stages[i])(p), fieldAt(stages[648 - i])(p))
  }
})

test('three treated spans are measured between the same original marks through every step 17 knot', () => {
  for (const gauge of [1, 5, 'rim'] as const) {
    for (const stage of stages.slice(264)) {
      const chord = middleChord(stage, gauge)
      const curve = materialLine(stage, gauge)
      assert.ok(chord.ends[0].equals(curve.points[0]))
      assert.ok(chord.ends[1].equals(curve.points.at(-1)!))
      assert.ok(chord.distance <= curve.total + 1e-12)
      assert.ok(curve.total <= chord.limit && curve.peak <= 1.02)
      assert.ok(curve.total >= chord.length * 0.98)
      const fine = materialLine(stage, gauge, true, 512)
      assert.ok(curve.total <= fine.total + 1e-12 && fine.peak < 1.02)
    }
  }
  near(materialLine(stages[468], 5).total, 5.006531916)
  near(materialLine(stages[468], 1).total, 1.000052149)
  near(materialLine(stages[468], 'rim').total, 0.999542559)
  near(materialLine(stages[324], 1).total, 1.015121325)
})

test('off-strip counterexample still rejects physical acceptance even without skin shear', () => {
  const end = stages[468]
  const map = fieldAt(end)
  for (const active of [true, false]) {
    const p = map({ x: 15, y: 3.6, z: 0 }, active)
    const q = map({ x: 15, y: 4.6, z: 0 }, active)
    const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
    near(d, 1.092619173)
    near(middleChord(end, 'cross', active).distance, d)
    assert.ok(materialLine(end, 'cross', active).total >= d)
  }
  const old = { ...end, flow: undefined }
  assert.ok(materialLine(old, 5).total > 5.72)
  assert.ok(materialLine(old, 1).total > 1.22)
})

test('fixed handoff, tapered displacement, symmetry and positive local orientation', () => {
  assert.throws(() => planes(new ArrayBuffer(48)))
  assert.throws(() => flow.plane(-1))
  assert.throws(() => flow.plane(61))
  const move = flow.plane(60)
  assert.equal(move(4.5, 0), undefined)
  assert.equal(move(0, -11), undefined)
  for (const { x, y, z } of [
    { x: 20, y: 2, z: -h },
    { x: 21, y: 0, z: 0 },
    { x: 21, y: 3, z: h },
  ]) {
    const q = move(y, 20.68 - x)!,
      r = move(-y, 20.68 - x)!
    near(q[0], -r[0])
    near(q[1], r[1])
    const p = { x, y, z }
    assert.deepEqual(fieldAt(stages[408])(p), fieldAt({ ...stages[408], flow: undefined })(p))
    for (const stage of stages.slice(409)) {
      assert.ok(strain(fieldAt(stage), p).det > 0)
    }
  }
})
test('actual shifted mesh keeps layer source and both transverse checks, including missing layers before', () => {
  const mesh = warpMesh(flow)
  const after = station(mesh, true)
  const before = station(mesh, false)
  assert.ok(after.some((row) => row.hits.some((v) => Math.abs(v.arm - v.after) > 0.01)))
  for (const stock of [null, ...trials]) {
    const s = history(stock ?? trials[0], flow)
    const rows = classify(after, s[468], !!stock)
    assert.equal(rows.length, 121)
    assert.ok(rows.every((v) => v.match && v.gap > 0.0124))
    const initial = classify(before, s[264], !!stock).filter((v) => v.match)
    assert.equal(initial.length, stock === trials[0] || stock === trials[1] ? 81 : 82)
  }
})
