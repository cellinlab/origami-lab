import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  batchCourse,
  batchFrame,
  startDrop,
  stride,
  seats,
  deposit,
  storage,
  parkedSheet,
} from '../src/line/batch.ts'
import { initial, advanceRun, virtualInput, toStation, logCSV } from '../src/line/controller.ts'
import { magazine, weighAt, feedEnd } from '../src/line/feeder.ts'
import { outputAt, delivered } from '../src/line/output.ts'
import { machine } from '../src/line/machine.ts'
import { crossing } from '../src/line/check.ts'

const batch = batchCourse()
test('Two sheets have disjoint receipts, known inventory and no empty beak or wing passes', () => {
  const run = advanceRun(initial(), 2e6, virtualInput('', batch), batch)
  assert.equal(run.phase, 'done')
  assert.equal(run.pos, 3060)
  assert.equal(run.log.length, 290)
  assert.equal(run.log.filter((e) => e.result === 'ack').length, 290)
  assert.deepEqual(
    run.log.filter((e) => e.caliper).map((e) => e.caliper!.um),
    [72, 72],
  )
  assert.equal(new Set(run.log.map((e) => e.id)).size, 290)
  assert.equal(logCSV(run, batch).trim().split('\n').length, 291)
  assert.ok(!run.log.some((e) => e.signal.includes('喙')))
  assert.deepEqual(machine(batchFrame(0)), machine(batchFrame(2 * stride)))
  const carried = (t: number) => batchFrame(t).feed!
  assert.ok(Math.abs(carried(4).arm.hz - carried(stride + 4).arm.hz - magazine.thickness) < 1e-10)
  assert.deepEqual(carried(feedEnd).arm, carried(stride + feedEnd).arm)
  for (let i = 0; i < 2 * stride; i += 0.5) {
    const q = batchFrame(i)
    assert.ok(q.op < 3 || q.op > 7)
    if (i % stride > startDrop + delivered) assert.equal(q.release, delivered)
  }
  assert.throws(() => batchFrame(2 * stride + 0.01), RangeError)
})
test('Fast forward checks the first sheet, then refuses a double pick and an occupied tray', () => {
  const goal = startDrop + stride
  for (const [id, at] of [
    ['1/O-5', startDrop + 5],
    ['1/A-home', stride],
    ['2/F-8', stride + weighAt],
  ] as const) {
    const stop = toStation(batch, goal, id)
    assert.equal(stop.pos, at)
    assert.equal(stop.phase, 'tripped')
    assert.equal(stop.log.at(-1)?.id, id)
  }
  const two = toStation(batchCourse(2), goal)
  assert.equal(two.pos, stride + weighAt)
  assert.equal(two.log.at(-1)?.result, 'reject')
  assert.equal(batchFrame(two.pos, 2).feed!.plies, 2)
  const jam = advanceRun(initial(), 2e6, virtualInput('2/O-1', batch), batch)
  assert.equal(jam.phase, 'tripped')
  assert.equal(jam.pos, goal + 1)
  assert.equal(deposit(1, batchFrame(jam.pos).release!).y, -250)
  const slip = toStation(batchCourse(1, 0.1), goal)
  assert.equal(slip.log.at(-1)?.result, 'reject')
  assert.equal(slip.pos, startDrop + 5)
})
test('Each seat takes the original pad handoff. The far sample is held through the return and second drop', () => {
  for (const lane of [0, 1] as const) {
    assert.deepEqual(deposit(lane, 0).paper, outputAt(0).paper)
    for (let t = 5; t <= delivered; t += 0.125) {
      const o = deposit(lane, t)
      assert.deepEqual(o.paper, parkedSheet(lane))
      if (o.y !== seats[lane] && t <= 9) assert.ok(o.out === 1 && o.gap === 1 && o.rise === 46)
    }
    const rack = storage(lane, delivered)
    if (!lane) assert.deepEqual(rack, storage(1))
    assert.equal(rack.filter((p) => p.shape === 'ball').length, 8)
  }
  assert.equal(batchFrame(stride * 2).release, delivered)
})
test('A tall rail collides with the tray post between stations even though both endpoints clear it', () => {
  const rail = storage(0).find((p) => p.id === 'rack-axis-1')!
  const post = (tray: number) =>
    machine({ ...batchFrame(0), tray }).find((p) => p.id === 'finger-1-post')!
  const a = post(0),
    b = post(280)
  const bad = structuredClone(rail)
  bad.size[2] = 30
  bad.center[2] = 75
  assert.ok(!crossing(a, bad, a, bad) && !crossing(b, bad, b, bad))
  assert.ok(crossing(a, bad, b, bad))
  assert.ok(!crossing(a, rail, b, rail))
})
