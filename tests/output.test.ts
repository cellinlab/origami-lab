import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceRun,
  initial,
  virtualInput,
  logCSV,
  toStation,
  stock,
  clearance,
  commissioning,
} from '../src/line/controller.ts'
import { feedEnd, withFeeder } from '../src/line/feeder.ts'
import { frame, last } from '../src/line/cycle.ts'
import {
  delivered,
  endOutput,
  frictionRequired,
  outputAt,
  outputFrame,
  outputRig,
  slide,
  startOutput,
  withOutput,
} from '../src/line/output.ts'
import { sequence, takeEnd } from '../src/line/preform.ts'

const plan = withFeeder(withOutput())
const point = feedEnd + startOutput
test('C13 transfers support before opening the C12 clamps and returning the empty carriage', () => {
  assert.equal(point, 1502)
  assert.equal(outputFrame(startOutput).form, takeEnd)
  assert.deepEqual(outputAt(0).take, sequence[takeEnd])
  assert.deepEqual(outputAt(0).paper, [280, -250, 170])
  assert.deepEqual(outputAt(5).paper, [280, -250, 124])
  assert.equal(outputAt(4).extension, 1)
  assert.equal(outputAt(4.5).extension, 0.5)
  assert.equal(outputAt(5).extension, 0)
  assert.equal(outputAt(5).gap, 0)
  assert.equal(outputAt(6).out, 0)
  assert.equal(outputAt(7).rise, 0)
  assert.equal(outputAt(8).y, -250)
  assert.equal(outputAt(8.5).paper[1], -380)
  assert.equal(outputAt(8.5).rise, 46)
  assert.equal(outputAt(9).paper[1], -510)
  assert.equal(outputAt(10).rise, 46)
  assert.equal(outputAt(delivered).rise, 0)
  assert.deepEqual(outputAt(delivered).paper, [280, -510, 124])
  for (let i = 0; i <= delivered * 4; i++) {
    const t = i / 4,
      q = outputFrame(startOutput + t)
    assert.equal(q.form, takeEnd)
    const r = outputAt(q.release!)
    if (t <= 5) {
      assert.equal(r.gap, 0)
      assert.equal(r.paper[2], 124 + r.rise)
    }
    if (t >= 5) {
      assert.equal(r.paper[1], r.y)
      assert.equal(r.paper[2], 124)
    }
    if (t > 8 && t < 9) assert.ok(r.rise === 46 && r.out === 1 && r.gap === 1)
    assert.equal(outputRig(r.y).length, 24)
  }
  for (let t = endOutput + 0.5; t <= last + delivered; t += 0.5) {
    const { release, ...q } = outputFrame(t)
    assert.equal(release, delivered)
    assert.deepEqual(q, frame(t - delivered))
  }
  assert.equal(plan.times.length, commissioning.times.length + delivered + feedEnd)
  assert.equal(stock(clearance), 'empty')
  assert.throws(() => outputAt(-1), RangeError)
  assert.throws(() => outputFrame(NaN), RangeError)
  assert.equal((slide.inY - slide.outY) / slide.lead, 32.5)
})
test('One continuous course through discharge and return, without losing any upstream stop', () => {
  const run = advanceRun(initial(), 1e6, virtualInput('', plan), plan)
  assert.equal(run.phase, 'done')
  assert.equal(run.log.length, 150)
  assert.equal(run.pos, 1566)
  assert.deepEqual(advanceRun(toStation(plan, point), 1e6, virtualInput('', plan), plan), run)
  assert.match(logCSV(run, plan), /O-5,1507,gripped,.*0\.15,0\.115/)
  assert.match(logCSV(run, plan), /O-9,1511,nest,/)
  assert.equal(toStation(withFeeder(withOutput(), 2), point).pos, 8)
  assert.equal(toStation(plan, point, 'F-8').phase, 'tripped')
  for (const { id, at } of plan.gates) {
    const failed = advanceRun(initial(), 1e6, virtualInput(id, plan), plan)
    assert.equal(failed.phase, 'tripped')
    assert.equal(failed.pos, at)
    assert.equal(failed.log.at(-1)?.id, id)
    assert.deepEqual(advanceRun(failed, 1e6, virtualInput('', plan), plan), failed)
  }
})
test('The support estimate can veto a good acknowledgement before release', () => {
  assert.ok(frictionRequired > 0.115 && frictionRequired < 0.116)
  assert.throws(() => withOutput(NaN))
  for (const mu of [0.05, 0.1, frictionRequired - 1e-6]) {
    const course = withFeeder(withOutput(mu))
    const run = advanceRun(initial(), 1e6, virtualInput('', course), course)
    assert.equal(run.phase, 'tripped')
    assert.equal(run.pos, point + 5)
    assert.equal(run.log.at(-1)?.result, 'reject')
    assert.equal(outputAt(outputFrame(run.pos - feedEnd).release!).gap, 0)
    assert.deepEqual(toStation(course, point + 10), run)
  }
})
