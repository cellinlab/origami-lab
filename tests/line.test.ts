import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advance,
  d,
  frame,
  last,
  operations,
  path,
  pickPlan,
  pickup,
  tip,
  paperHeight,
} from '../src/line/cycle.ts'
import { machine, type Part } from '../src/line/machine.ts'
import { check, crossing } from '../src/line/check.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { mm } from '../src/models/crane/pattern.ts'
test('Line layout passes whole-segment sweep and parks before every transfer', () => {
  const { parts, pairs, transfers, intervals } = check()
  assert.equal(intervals, last)
  assert.equal(transfers, 3)
  assert.equal(pairs, (last * parts * (parts - 1)) / 2)
  const bad = path.map((q) => ({ ...q }))
  const before = bad.findIndex((q) => q.tray === 0) - 1
  bad[before].z = 3
  assert.throws(() => check(bad), /press interlock/)
  bad[before].z = d.park - 1
  assert.throws(() => check(bad), /transfer interlock/)
  assert.throws(() => check([{ ...path[pickup], x: -100 }]), /overhang/)
  assert.throws(() => check([{ ...path[0], x: NaN }]), /invalid pose/)
  assert.throws(() => check([{ ...path[0], z: -1 }]), /travel limit/)
})
test('Between-stop collision with both endpoints clear is detected, tangency allowed', () => {
  const box = (x: number, y = 0): Part => ({
    size: [2, 2, 2],
    center: [x, y, 0],
    paint: 'steel',
    id: 'block',
    group: 'bed',
    shape: 'box',
  })
  const hit = crossing(box(-4), box(0), box(4), box(0))
  assert.ok(hit && Math.abs(hit.lo - 0.25) < 1e-8 && Math.abs(hit.hi - 0.75) < 1e-8)
  assert.equal(crossing(box(-4, 2), box(0), box(4, 2), box(0)), undefined)
})
test('All rendered machine box planes follow the sweep parameter including the quill', () => {
  for (let i = 0; i < last; i++) {
    const a = machine(path[i]),
      b = machine(path[i + 1])
    const t = 0.38,
      u = t * t * (3 - 2 * t)
    machine(frame(i + t)).forEach((p, k) => {
      for (const field of ['size', 'center'] as const)
        p[field].forEach((v, j) => {
          const x = a[k][field][j],
            y = b[k][field][j]
          assert.ok(Math.abs(v - x - (y - x) * u) < 1e-8, p.id)
        })
    })
  }
})
test('Every failed inspection blocks even a jump over the gate and remains stopped until cleared', () => {
  operations.forEach((_, op) => {
    const gate = path.findIndex((p) => p.op === op && p.gate)
    assert.ok(gate >= 0)
    for (const t of [0, gate - 0.1, gate])
      assert.deepEqual(advance(t, last, op), { time: gate, halt: true })
    assert.equal(advance(gate, 1, -1).time, gate + 1)
  })
  assert.equal(advance(0, last, -1).time, last)
  assert.equal(path[pickup].jaw, d.jawHome)
  assert.ok(path[pickup + 1].jaw < d.jawHome)
})
test('B09 tracks the same paper point during proof lift with nominal margin at both slot ends', () => {
  assert.ok(pickPlan.rimClearance > 0.6 && pickPlan.chordError < 0.02)
  const t0 = pickup - d.chords
  const p0 = simulate(path[t0].paper),
    lifted = simulate(path[pickup].paper)
  const corner = p0.findIndex((p, i) => Math.abs(p.y + mm) < 1e-7 && lifted[i].z > 0)
  assert.ok(corner >= 0)
  for (let k = 0; k <= 80; k++) {
    const q = frame(t0 + (d.chords * k) / 80)
    const p = simulate(q.paper)[corner]
    const f = pickPlan.radius / (pickPlan.hinge + mm)
    const y = pickPlan.hinge + (p.y - pickPlan.hinge) * f
    assert.ok(Math.hypot(q.y - y, q.z - d.hover - p.z * f) < 0.02)
    assert.equal(q.jaw, d.jawHome)
  }
})
test('C17 follows the original beak vertex at stops and leaves clearance on both sides', () => {
  const i = path.findIndex((q) => q.op === 6)
  const end = path.findIndex((q) => q.op === 6 && q.gate)
  for (let j = i; j <= end; j++) {
    const q = frame(j),
      p = simulate(q.paper)[tip]
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) < 1e-8)
  }
  for (let k = 0; k <= 20 * (end - i); k++) {
    const q = frame(i + k / 20)
    for (const p of simulate(q.paper)) {
      const h = paperHeight(q) + p.z
      assert.ok(h > 1.7 && h < q.z - 2.7)
    }
  }
})
