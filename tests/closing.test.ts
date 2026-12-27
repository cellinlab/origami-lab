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
  assert.equal(run.pos, 1519)
  assert.equal(run.log.at(-1)?.result, 'reject')
  assert.match(logCSV(run, course), /B09-Q,1519,sheet,.*reject,0,12\.339\d+,6\.164/)
  assert.deepEqual(advanceRun(run, 1e6, virtualInput(), course), run)
  assert.deepEqual(advanceRun(prime(course), 1e6, virtualInput(), course), run)
  for (const g of course.gates.slice(0, -1)) {
    const s = prime(course, g.id)
    assert.equal(s.phase, 'tripped')
    assert.equal(s.pos, g.at)
    assert.equal(s.log.at(-1)?.result, 'timeout')
  }
})
