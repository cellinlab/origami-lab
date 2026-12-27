import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3, Triangle } from 'three'
import { closingFiles } from '../scripts/closing.ts'
import { bridge, closingStop, frontGuide, frontRod, relief } from '../src/line/bridge.ts'
import { foldedAt, sequence } from '../src/line/preform.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { extendForm, strokes, inspect } from '../src/line/closing.ts'
import { prime, branch, inspectedFrame, inspectionCourse } from '../src/line/inspection.ts'
import { advanceRun, initial, virtualInput, logCSV } from '../src/line/controller.ts'

const base = unpackForm(
  Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
)
const blocks = closingFiles()
const sheet = extendForm(base, blocks)
const course = inspectionCourse(sheet)
const arm = bridge(sheet)
test('Closure inherits the sheet and all hardware at the last supported clamp pose', () => {
  assert.equal(branch, 1137)
  assert.deepEqual(sequence[foldedAt], closingStop(0))
  assert.deepEqual(arm.parts(foldedAt, 0), bridge(base).parts(foldedAt))
  assert.equal(inspectedFrame(branch + 7.5).form, foldedAt)
  assert.equal(inspectedFrame(branch + 7.5).closing, 7.5)
  assert.throws(() => arm.parts(foldedAt + 1, 1), /locked/)
  assert.throws(() => sheet.skin(sheet.last + 1, 1), /flip/)
  assert.throws(() => extendForm(base, blocks.slice(1)), /input/)
  const bad = blocks[0].slice(0)
  new Int32Array(bad)[4]++
  assert.throws(() => extendForm(base, [bad, ...blocks.slice(1)]), /seam/)
})
test('Old guide and unrelieved wing pad both fail on the original material', () => {
  const q = closingStop(770 - 510)
  const v = sheet.skin(q.k)
  const vertex = (j: number) => new Vector3().fromArray(v, j * 3)
  const pad = arm.pose(q)[1]
  const old = pad.ends[0]
    .clone()
    .addScaledVector(pad.point.clone().sub(pad.ends[0]).normalize(), relief)
  const face = new Triangle(vertex(3634), vertex(3859), vertex(3860))
  const dist = (c: Vector3) => face.closestPointToPoint(c, new Vector3()).distanceTo(c)
  assert.ok(dist(old) < 1.778)
  assert.ok(dist(pad.ends[0]) > 1.78 && dist(pad.ends[0]) < 1.8)
  const front = arm.pose(closingStop(strokes))[3]
  const reach = Math.min(...front.ends.map((p) => p.x + frontRod))
  assert.ok(reach < 66 && reach > frontGuide + 4.89)
})
test('All four ordered stacks are still far from flat', () => {
  const first = inspect(sheet, 0),
    end = inspect(sheet, strokes)
  assert.equal(first.gap, null)
  assert.equal(inspect(sheet, 218).gap, null)
  assert.ok(inspect(sheet, 219).gap! > 17.26)
  assert.equal(strokes, 382)
  assert.ok(Math.abs(first.offset - 23.62086555) < 1e-7)
  assert.ok(Math.abs(end.offset - 12.33947241) < 1e-7)
  assert.ok(Math.abs(end.gap! - 6.16441983) < 1e-7)
  assert.ok(end.rows.every((r) => r.passes.join() === '1,2,3,4'))
  assert.equal(end.pass, false)
  for (let i = 0; i < strokes; i++) assert.equal(inspect(sheet, i + 0.5).pass, false)
})
test('Good feedback cannot authorize a flip and fast-forward cannot bypass a missing input', () => {
  const run = advanceRun(initial(), 1e6, virtualInput(), course)
  assert.equal(run.phase, 'tripped')
  assert.equal(run.pos, 1528)
  assert.equal(run.log.at(-1)?.result, 'reject')
  assert.match(logCSV(run, course), /B09-Q,1528,sheet,.*reject,0,12\.339\d+,6\.164/)
  assert.deepEqual(advanceRun(run, 1e6, virtualInput(), course), run)
  assert.deepEqual(advanceRun(prime(course), 1e6, virtualInput(), course), run)
  for (const g of course.gates.slice(0, -1)) {
    const s = advanceRun(prime(course, g.id), 1e6, virtualInput(g.id, course), course)
    assert.equal(s.phase, 'tripped')
    assert.equal(s.pos, g.at)
    assert.equal(s.log.at(-1)?.result, 'timeout')
  }
})

import { nipAt, nipRig, pressed, touch, clear, dock, punch } from '../src/line/nip.ts'
test('Independent Z slides support first and unload before the forward stroke reverses', () => {
  assert.deepEqual(nipRig(0), nipRig(clear))
  assert.equal(prime(course, '', 'press').pos, branch + dock)
  assert.equal(prime(course, '', 'clamped').pos, branch + pressed)
  assert.equal(nipAt(touch - 1).hi, 138)
  assert.equal(nipAt(touch - 1).lo, nipAt(touch).lo)
  assert.ok(nipAt(touch + 1).lo < nipAt(touch).lo - 0.044)
  assert.equal(nipAt(pressed + 1).lo, nipAt(pressed).lo)
  assert.equal(nipAt(pressed + 1).hi, 138)
  assert.equal(nipAt(pressed + 2).lo, 102.5)
  assert.equal(nipAt(pressed + 2).y, punch.y)
  assert.equal(nipAt(pressed + 3).y, punch.park)
  assert.throws(() => nipAt(clear + 0.1), /travel/)
  for (let t = 1; t <= clear; t++) {
    const q = nipAt(t),
      a = nipAt(t - 1)
    const mid = inspectedFrame(branch + t - 0.5)
    assert.equal(mid.closing, (q.k + a.k) / 2)
    assert.equal(mid.pressStroke, t - 0.5)
    if (a.y !== q.y) {
      assert.equal(a.lo, 102.5)
      assert.equal(a.hi, 138)
      assert.equal(a.k, q.k)
    }
    if (t >= touch && t <= pressed) {
      assert.equal(q.y, punch.y)
      assert.ok(q.hi - q.lo - 2 * punch.r >= 4.95)
      assert.ok(q.hi - q.lo < a.hi - a.lo)
    }
    const r = nipRig(t - 1),
      s = nipRig(t)
    for (const [i, p] of nipRig(t - 0.5).entries())
      for (const j of [0, 1, 2])
        assert.ok(Math.abs(p.center[j] - (r[i].center[j] + s[i].center[j]) / 2) < 1e-9)
  }
})
test('Simulated loss of support must also stop the direct press shortcut', () => {
  const run = prime(course, 'P-222', 'clamped')
  assert.equal(run.phase, 'tripped')
  assert.equal(run.pos, branch + touch - 1)
  assert.equal(run.log.at(-1)?.fault, '底托未承载')
  const v = inspectedFrame(run.pos)
  assert.equal(nipAt(v.pressStroke!).hi, 138)
  assert.equal(v.closing, dock)
  assert.throws(() => virtualInput('B09-Q', course), /unknown/)
})
