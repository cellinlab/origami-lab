import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodeGather } from '../src/line/gather.ts'
import { feedCheck } from '../src/line/feederCheck.ts'
import { feedAt, feedFrame, feedEnd, withFeeder, weighAt, magazine } from '../src/line/feeder.ts'
import {
  commissioning,
  virtualInput,
  initial,
  advanceRun,
  logCSV,
  atLip,
  toStation,
} from '../src/line/controller.ts'
import { formStart, last, path } from '../src/line/cycle.ts'
import { takeStart } from '../src/line/preform.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { closingFiles } from '../scripts/closing.ts'
import { extendForm } from '../src/line/closing.ts'
import { prime, inspectionCourse, branch } from '../src/line/inspection.ts'
const sp = decodeGather(new Uint8Array(readFileSync('public/physics/square.bin')).buffer)
const line = withFeeder(commissioning),
  double = withFeeder(commissioning, 2)
const target = feedEnd + formStart + takeStart
test('A01 covers the travel, both approach envelopes and the handoff', () => {
  for (const pick of [1, 2] as const) {
    const r = feedCheck(sp, pick)
    assert.equal(r.travel, 676)
    assert.ok(r.guide > 0.52 && r.footprint > 5.23)
    assert.ok(r.forkMargin > 2.85)
    assert.throws(() => feedCheck(sp, pick, 8), /sensor-1 stock/)
    const q = feedAt(weighAt, pick)
    assert.ok(q.arm.cup && !q.arm.tray)
    assert.equal(q.fork, magazine.reach)
    assert.ok(Math.abs(q.arm.hz - q.arm.z - (magazine.thickness * pick) / 2) < 1e-9)
  }
  assert.deepEqual(feedAt(feedEnd).head, path[0])
  assert.throws(() => feedFrame(8.01, 2))
  assert.throws(() => withFeeder(line))
})
test('single sheet with prefix reaches empty return, each missing input holds the correct load', () => {
  const read = virtualInput('', line)
  const run = advanceRun(initial(), 1e6, read, line)
  assert.equal(run.pos, 1555)
  assert.equal(run.pos, last + feedEnd)
  assert.equal(run.phase, 'done')
  assert.equal(run.log.length, 139)
  assert.deepEqual(
    run.log.slice(feedEnd).map((e) => e.id),
    commissioning.gates.map((g) => g.id),
  )
  const csv = logCSV(run, line)
  assert.match(csv, /F-8,8,cup,.*72,55,90/)
  assert.match(csv, /A-1538-1,1555,empty,/)
  for (const gate of line.gates) {
    const s = advanceRun(initial(), 1e6, virtualInput(gate.id, line), line)
    assert.equal(s.pos, gate.at)
    assert.equal(s.phase, 'tripped')
    assert.equal(s.log.at(-1)?.id, gate.id)
    assert.equal(s.log.at(-1)?.result, 'timeout')
    if (gate.id === 'F-13') assert.ok(feedAt(s.pos).arm.cup)
    if (gate.id === 'F-9') assert.equal(feedAt(s.pos).arm.hx, magazine.x)
  }
  const cut = toStation(line, target)
  assert.equal(cut.pos, target)
  assert.deepEqual(advanceRun(cut, 1e6, read, line).log, run.log)
  assert.equal(toStation(line, target, 'F-4').pos, 4)
})
test('fast-forward and simulated success cannot override a local double-sheet rejection', () => {
  const bad = advanceRun(initial(), 1e6, virtualInput('', double), double)
  assert.equal(bad.phase, 'tripped')
  assert.equal(bad.pos, weighAt)
  assert.equal(bad.log.at(-1)?.caliper?.um, 144)
  assert.equal(bad.log.at(-1)?.result, 'reject')
  assert.deepEqual(toStation(double, target), bad)
  assert.deepEqual(atLip(double), bad)
  assert.deepEqual(advanceRun(bad, 100, virtualInput('', double), double), bad)
})
test('inspection after feed retains the B09 stop at the same physical pose', () => {
  const base = unpackForm(
    Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
  )
  const inspection = inspectionCourse(extendForm(base, closingFiles()))
  const test = withFeeder(inspection)
  const at = prime(test)
  assert.equal(at.pos, feedEnd + branch)
  const end = advanceRun(at, 1e6, virtualInput('', test), test)
  assert.equal(end.pos, feedEnd + 1536)
  assert.equal(end.log.at(-1)?.id, 'B09-Q')
  assert.equal(end.log.at(-1)?.result, 'reject')
  assert.equal(prime(withFeeder(inspection, 2), '', 'peak').pos, weighAt)
})
