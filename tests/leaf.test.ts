import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { checkHold, validateLeaf, verifyHandoff, transferClearance } from '../src/line/leafCheck.ts'
import {
  program,
  leafAt,
  materialPoint,
  tutorial,
  rig,
  crests,
  grips,
  sense,
  foldStation as f,
  targets,
  bearing,
} from '../src/line/leaf.ts'
import { frame, path, advance, leafStart, leafEnd } from '../src/line/cycle.ts'
import { leafLoad, holdingThreshold } from '../src/line/leafLoad.ts'
import { material, mm } from '../src/models/crane/pattern.ts'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, [a, b].join(' '))
test('A03 is part of the uninterrupted A02 to tray program and resets before gathering', () => {
  assert.equal(path[leafStart - 1].score?.phase, 'done')
  assert.equal(path[leafEnd + 1].op, 2)
  assert.deepEqual(rig(program[0]), rig(program.at(-1)!))
  assert.equal(leafEnd - leafStart, 77)
  assert.equal(path[leafEnd].gate, true)
  for (const [k, q] of program.entries()) {
    const i = k + leafStart
    assert.equal(path[i].gate, !!q.gate)
    assert.equal(frame(i).leaf, k)
    if (k > 0) {
      near(frame(i - 0.75).leaf!, k - 1 + 0.15625)
      assert.deepEqual(advance(i - 0.2, 0.6, 8).halt, !!q.gate)
      if (q.gate) assert.equal(advance(i, 2, 8).time, i)
    }
    for (const part of rig(q))
      if (part.id.endsWith('servo')) {
        assert.ok(part.center[2] + 10 <= 186 && part.center[2] - 10 >= 36)
      }
  }
  const last = program.at(-1)!
  for (const v of material) {
    const p = new Vector3(v.x * mm, v.y * mm, 0)
    assert.ok(materialPoint(last, p).distanceTo(materialPoint(program[0], p)) < 1e-9)
  }
})
test('Four machine folds match the same 72 micron material skins in the tutorial after undoing the viewing flip', () => {
  const Y = new Vector3(0, 1, 0),
    Z = new Vector3(0, 0, 1)
  for (const [i, peak] of crests.entries())
    for (let k = 0; k <= 40; k++) {
      const q = leafAt(peak - 2 + k / 10),
        b = tutorial(q)
      assert.equal(q.fold, i)
      near(q.yaw, targets[i])
      near(b.angle, q.angle * sense(q))
      const base = new Vector3(q.x, 0, q.z)
      for (const v of material) {
        for (const side of [-1, 1]) {
          const p = new Vector3(v.x * mm, v.y * mm, (side * f.gauge) / 2)
          const ref = b.map(p).applyAxisAngle(Y, -b.flip).applyAxisAngle(Z, q.yaw).add(base)
          assert.ok(materialPoint(q, p).distanceTo(ref) < 1e-7)
        }
      }
    }
})
test('Every lip remains on the intended outer tangent plane and within both possible footprints', () => {
  for (const peak of crests)
    for (let i = 0; i <= 64; i++) {
      const q = leafAt(peak - 2 + i / 16)
      for (const side of [-1, 1]) {
        const { y, z, angle } = bearing(q, side)
        for (const [u, v] of grips) {
          const start = new Vector3(
            side * u,
            side * f.reach + v * sense(q),
            (-sense(q) * f.gauge) / 2,
          ).applyAxisAngle(new Vector3(0, 0, 1), -q.yaw)
          assert.ok((2 * mm - Math.abs(start.x) - Math.abs(start.y)) / Math.SQRT2 > 4)
          const lip = new Vector3(
            q.x + side * u,
            y + v * Math.cos(angle) - 6 * Math.sin(angle),
            z + v * Math.sin(angle) + 6 * Math.cos(angle),
          )
          near(lip.distanceTo(materialPoint(q, start)), 0)
        }
      }
    }
})
test('The old beam contacts the bridge and the original transfer clips the mast under 9 mm drape', () => {
  assert.throws(() => validateLeaf(34), /shuttle-beam A03-leaf-1-bridge/)
  assert.deepEqual(transferClearance(39, 9), ['A03-drive1-tower'])
  assert.deepEqual(transferClearance(150, 20), [])
  const r = validateLeaf()
  assert.ok(r.depth > 0 && r.depth < 15 && r.margin > 3 && r.parts === 40)
  near(r.gap, 3.928)
  near(r.strain, 0.018)
})
test('Missing vacuum, low head, rotation under clamping or crossing without retraction is rejected', () => {
  const q = program[crests[0]]
  assert.throws(() => checkHold({ ...q, leaves: false }), /unsupported/)
  assert.throws(() => checkHold({ ...q, hz: 140 }), /bend interlock/)
  assert.throws(() => checkHold({ ...q, yaw: 0.1 }), /leaf lock/)
  assert.throws(() => checkHold({ ...program[3], hz: 45 }), /lost centre/)
  assert.throws(() => verifyHandoff({ ...program[5], away: 39 }, program[6]), /crossing interlock/)
  assert.throws(
    () => verifyHandoff(program[2], { ...program[3], hx: f.tray + 1 }),
    /switch under motion/,
  )
})
test('Quasi-static plate resultants balance gravity and opposing fold couples, loss of vacuum fails', () => {
  for (const peak of crests)
    for (const angle of [0, 0.5, 1, 1.5, 2]) {
      const q = leafAt(peak - angle)
      for (const torque of [-1, 1]) {
        let moment = 0
        for (const r of leafLoad(q, torque)) {
          const c = Math.cos(r.angle),
            s = Math.sin(r.angle)
          let Y = 0,
            Z = 0,
            M = 0
          r.pads.forEach(({ normal, shear }, k) => {
            Y += c * shear - s * normal
            Z += s * shear + c * normal
            M += grips[k][1] * normal
          })
          near(Y, 0)
          near(Z, r.W)
          near(M, r.torque)
          moment += M + (r.centre - r.y) * r.W
          assert.ok(r.reserve > 0)
        }
        near(moment, 0)
        assert.ok(leafLoad(q, torque, 0.2).every((p) => p.reserve < 0))
      }
    }
})
test('Fold-wide vacuum guard covers every point in the degree sweep', () => {
  const threshold = holdingThreshold()
  assert.ok(threshold > 0.53 && threshold < 0.54)
  for (const peak of crests)
    for (let k = 0; k <= 180; k++) {
      const q = leafAt(peak - 2 + k / 90)
      for (const m of [-1, 1]) assert.ok(leafLoad(q, m, threshold).every((p) => p.reserve >= 0))
    }
})
