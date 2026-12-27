import assert from 'node:assert/strict'
import test from 'node:test'
import { lineSheet } from '../scripts/lineSheet.ts'
import { reverseSheet } from '../scripts/reverseSheet.ts'
import { checkContact, disk } from '../scripts/reverseContact.ts'
import {
  actions,
  advance,
  dockIndex,
  gates,
  reversePlan,
  stops,
  supports,
} from '../src/line/reverse.ts'
import { decodeReverse } from '../src/line/reversePath.ts'
import { turnaround, turnParts, world } from '../src/line/turnover.ts'
import { indices, vertices } from '../src/line/skins.ts'
import { fixture } from '../src/line/handoff.ts'
import { Vector3 as V } from 'three'
import { d } from '../src/line/cycle.ts'
import { crossing } from '../src/line/check.ts'
const sheet = lineSheet(),
  path = reverseSheet(sheet),
  base = turnaround(sheet),
  plan = reversePlan(base, path)
const near = (a: number, b: number, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)

test('Reverse path branches at the double landing, carrying the original sheet and both edge clamps', () => {
  assert.equal(plan.all.length, 412)
  assert.deepEqual(path.poles(0), sheet.poles(510))
  assert.throws(() => decodeReverse(sheet, new ArrayBuffer(8)))
  assert.throws(() => path.at(0.125))
  for (let i = 0; i <= dockIndex; i++) assert.equal(plan.all[i], base.all[i])
  const first = vertices(path.poles(0))
  for (let k = 0; k <= 20; k++) {
    const p = vertices(path.poles(k))
    for (const ix of [
      0,
      17 * 225 + 34,
      34 * 225 + 17,
      60 * 225 + 221,
      221 * 225 + 60,
      224,
      224 * 225,
    ]) {
      for (const j of [ix, ix + 225 ** 2])
        near(new V().fromArray(p, j * 3).distanceTo(new V().fromArray(first, j * 3)), 0)
    }
    const q = plan.sample(385 + k)
    assert.equal(q.drive.k, 510 + k)
    assert.deepEqual(q.hands.slice(2), base.all[378].hands.slice(2))
    const cup = world(q, new V().fromArray(p, 216 * 226 * 3))
    near(cup.y, q.drive.y)
    near(cup.z, q.drive.z + d.deck + 1.3)
  }
  near(path.pose(20).upper.z - path.pose(0).upper.z, 9, 0.002)
  near(path.pose(20).tip.z - path.pose(0).tip.z, 8.915, 0.002)
  const end = plan.sample(408)
  const point = world(end, new V().fromArray(vertices(path.poles(20)), (225 ** 2 + 207 * 226) * 3))
  near(point.distanceTo(new V(0, end.drive.ballY, end.drive.ballZ + d.deck)), fixture.nose)
})
test('A single continuous disk covers the front seat and the moving upper rim separately, rejecting overhangs', () => {
  const proof = checkContact(path)
  assert.ok(
    proof.front > 0 &&
      proof.touched > 12000 &&
      proof.min > 0.32 &&
      proof.max < 1.65 &&
      proof.drift < 0.021,
  )
  const a = vertices(path.poles(0)),
    b = vertices(path.poles(1))
  assert.throws(() => disk(indices().all.array, a, b, -48, -48, 4))
  assert.throws(() => disk(indices().all.array, a, b, 64, 64, 2))
  assert.throws(() => disk(indices().all.array, a, b, -42, -48, 4))
})
test('No double vacuum on the same ply, no unsupported retraction, no probe with the front cylinder up', () => {
  for (let j = 378; j <= 411; j += 0.25) {
    const q = plan.sample(j),
      s = supports(j)
    assert.ok(s.rear && s.sides && !(s.front && s.upper))
    if (q.seat < 60.7) assert.ok(s.upper || s.probe)
    if (q.drive.k > 510 || q.drive.ballY !== fixture.parkY) assert.equal(q.seat, fixture.lowerSeat)
    if (j >= 409) assert.ok(s.probe && !s.upper)
  }
  const q = plan.sample(408)
  const actual = turnParts(q),
    bad = turnParts({ ...q, seat: 60.7 })
  // During insertion the old raised socket would obstruct the tip.
  const entry = turnParts({ ...plan.sample(407), seat: 60.7 })
  const clash = (parts: typeof actual) => {
    const cup = parts.find((p) => p.id === 'socket-cup')!,
      tip = parts.find((p) => p.id === 'handoff-tip')!
    return crossing(cup, tip, cup, tip)
  }
  assert.ok(clash(entry))
  assert.equal(clash(actual), undefined)
  assert.equal(clash(bad), undefined)
})
test('Each command in the reverse branch has affine centre and size on its complete segment', () => {
  for (let i = 378; i < 411; i++) {
    const a = turnParts(plan.sample(i)),
      b = turnParts(plan.sample(i + 1)),
      m = turnParts(plan.sample(i + 0.35))
    m.forEach((p, j) => {
      assert.equal(p.id, a[j].id)
      for (const key of ['center', 'size'] as const)
        p[key].forEach((v, k) => near(v, a[j][key][k] * 0.65 + b[j][key][k] * 0.35))
    })
  }
})
test('Timeline reaches every guard exactly, including a dropped frame over the suction change', () => {
  assert.equal(actions.length, 28)
  assert.equal(stops.length, actions.length)
  assert.deepEqual(
    stops.slice(16).map((t) => plan.locate(t).index),
    [378, 380, 381, 382, 383, 384, 385, 405, 407, 408, 409, 411],
  )
  for (let i = 0; i < stops.length; i++) assert.equal(plan.locate(stops[i]).step, i)
  for (let j = 0; j < gates.length; j++) {
    const { at } = gates[j]
    assert.deepEqual(advance(stops[at - 1], 100, j), { time: stops[at], halt: true })
    assert.deepEqual(advance(stops[at], 0.25, j), { time: stops[at], halt: true })
  }
  assert.deepEqual(advance(0, 200, -1), { time: stops.at(-1), halt: false })
  let k = 0
  for (let t = 0; t < stops.at(-1)!; t += 0.037) {
    const { index } = plan.locate(t)
    assert.ok(index >= k)
    plan.sample(index)
    k = index
  }
  assert.throws(() => plan.sample(411.01))
})

import loads from '../src/line/reactions.json' with { type: 'json' }
import report from '../src/line/reverse.json' with { type: 'json' }
test('The chosen contact reduces lateral thrust and the static table tracks the same pose', () => {
  const target = path.pose(20)
  assert.equal(loads.grid, report.grid)
  assert.deepEqual(loads.contact, target.lower)
  const ratio = (target.lower.y - target.ball.y) / (target.lower.z - target.ball.z)
  const p = vertices(path.poles(20)),
    ix = 203 * 226 * 3
  const before = (p[ix + 1] - p[ix + 1 + p.length / 2]) / (p[ix + 2 + p.length / 2] - p[ix + 2])
  assert.ok(ratio < 0.7 * before && ratio > 0.26)
  for (const mu of [0.15, 0.3, 0.5]) {
    const series = loads.cases.filter((v) => v.mu === mu)
    assert.deepEqual(
      series.map((v) => v.lift),
      [0, 0.25, 0.5, 1, 2],
    )
    for (const v of series) {
      near(v.lateral, ratio * v.lift)
      assert.ok(v.rear > 0 && v.cup >= 0.05 && v.probe >= 0.05)
      if (!v.lift) near(v.probe, v.cup)
    }
  }
})
