import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceRun,
  initial,
  requests,
  virtualInput,
  unload,
  stock,
  clearance,
  currentRequest,
  logCSV,
  timeoutMs,
  scanMs,
} from '../src/line/controller.ts'
import { last, path, formStart, gatherStart, frame, d } from '../src/line/cycle.ts'
import {
  sequence,
  exchangeAt,
  clampAt,
  backExchange,
  backReturn,
  landedAt,
  unloadAt,
} from '../src/line/preform.ts'
const finish = 1e6
const good = virtualInput()
test('one virtual cycle returns empty to A, with all receipts independent of preview frame rate', () => {
  const nominal = advanceRun(initial(), finish, good)
  assert.equal(nominal.phase, 'done')
  assert.equal(nominal.pos, last)
  assert.equal(path[last].tray, -d.pitch)
  assert.equal(path[last].paper, 0)
  assert.equal(requests.length, 122)
  assert.equal(new Set(requests.map((r) => r.id)).size, requests.length)
  assert.equal(logCSV(nominal).trim().split('\r\n').length, requests.length + 1)
  assert.equal(nominal.log.length, requests.length)
  assert.ok(nominal.log.every((e) => e.result === 'ack'))
  for (const dt of [7.35, 99, 3400]) {
    let run = initial()
    for (let t = 0; t < finish && run.phase !== 'done'; t += dt) run = advanceRun(run, dt, good)
    assert.deepEqual(run.log, nominal.log)
    assert.ok(Math.abs(run.clock - nominal.clock) < 1e-5)
  }
})
test('suppress each virtual input independently, even at the same axis position', () => {
  requests.forEach((gate, i) => {
    const stopped = advanceRun(initial(), finish, virtualInput(gate.id))
    assert.equal(stopped.phase, 'tripped')
    assert.equal(stopped.pos, gate.at)
    assert.equal(currentRequest(stopped), gate)
    assert.equal(stopped.log.length, i + 1)
    assert.equal(stopped.log.at(-1)?.result, 'timeout')
    assert.equal(stopped.wait, timeoutMs)
    assert.deepEqual(advanceRun(stopped, finish, good), stopped)
  })
})
test('late, stale, absent and bouncing acknowledgements cannot start motion', () => {
  for (const read of [
    () => undefined,
    () => ({ id: requests[1].id, ok: true }),
    (g: (typeof requests)[number], age: number) => ({ id: g.id, ok: age % (3 * scanMs) !== 0 }),
    (g: (typeof requests)[number], age: number) => ({ id: g.id, ok: age > timeoutMs - 2 * scanMs }),
  ]) {
    const s = advanceRun(initial(), finish, read)
    assert.equal(s.phase, 'tripped')
    assert.equal(s.pos, 1)
  }
  assert.throws(() => advanceRun(initial(), NaN, good))
  assert.throws(() => advanceRun(initial(), -1, good))
})
test('loss of takeover acknowledgement keeps the incumbent support commanded', () => {
  const stop = (fault: string) => {
    const gate = requests.find((g) => g.fault === fault)!
    return advanceRun(initial(), finish, virtualInput(gate.id)).pos
  }
  assert.equal(stop('前排承载不足'), gatherStart + 11)
  assert.equal(stop('下吸座失压'), gatherStart + 22)
  for (const [i, key] of [
    [exchangeAt, 'tip'],
    [clampAt, 'rod'],
    [landedAt, 'grip'],
    [backExchange, 'tip'],
    [backReturn, 'rod'],
  ] as const) {
    assert.equal(stop(sequence[i].gate), formStart + i)
    assert.equal(sequence[i][key], true)
    if (i === landedAt) assert.equal(sequence[i + 1].rearOpen, 1)
    else assert.equal(sequence[i + 1][key], false)
  }
  assert.equal(stop('取件未确认'), unload)
  assert.equal(frame(unload).form, unloadAt)
  const q = sequence[unloadAt]
  assert.ok(q.landed && q.front && q.paper && !q.grip)
  assert.equal(stop('取件区仍占用'), clearance)
  assert.equal(sequence[unloadAt + 1].axis, q.axis)
  assert.equal(
    stop('喙部推杆未退清'),
    path.findIndex((s) => s.gate && s.op === 6),
  )
  assert.equal(stop('回程区未清空'), last - 2)
})

test('log follows the sample into C12 until the tray clears, empty travel cannot report a finished bird', () => {
  const nominal = advanceRun(initial(), finish, good)
  const csv = logCSV(nominal)
    .trim()
    .split('\r\n')
    .slice(1)
    .map((row) => row.split(','))
  assert.equal(csv.length, requests.length)
  for (const [id, node, part] of csv) {
    assert.equal(
      part,
      Number(node) <= unload ? 'sheet' : Number(node) < clearance ? 'gripped' : 'empty',
    )
    assert.equal(id[0], 'ABC'[1 + path[Number(node)].tray / d.pitch])
  }
  assert.equal(stock(clearance, true), 'unknown')
  const blocked = advanceRun(
    initial(),
    finish,
    virtualInput(requests.find((r) => r.at === clearance)!.id),
  )
  assert.match(logCSV(blocked), /,unknown,.*timeout/)
  assert.throws(() => virtualInput('unrecognised'))
})
