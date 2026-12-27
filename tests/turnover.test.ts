import assert from 'node:assert/strict'
import test from 'node:test'
import { lineSheet } from '../scripts/lineSheet.ts'
import {
  advance,
  gates,
  grips,
  marks,
  rig,
  stops,
  turnaround,
  turnParts,
  times,
  world,
} from '../src/line/turnover.ts'
import { program } from '../src/line/handoff.ts'
import { indices, vertices } from '../src/line/skins.ts'
import { receivingRims } from '../src/line/receiver.ts'
import loads from '../src/line/grip.json' with { type: 'json' }
import kami from '../src/physics/kami.json' with { type: 'json' }
import { Vector3 as V } from 'three'
const paper = lineSheet(),
  lift = program(paper),
  plan = turnaround(paper, lift)
const close = (a: number, b: number, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
test('B09 and B10 join without swapping or skipping skins, including the carry after releasing the probe', () => {
  assert.equal(plan.all.length, 381)
  assert.deepEqual(
    stops.map((t) => plan.locate(t).index),
    [...lift.marks.slice(0, 7), ...marks.map((i) => i + plan.start)],
  )
  for (let i = 0; i < plan.all.length; i++) {
    const a = plan.all[i],
      b = plan.sample(i)
    close(a.drive.k, b.drive.k)
    if (i <= plan.start) assert.deepEqual(a.drive, lift.nodes[i])
    if (i > 0) assert.ok([0, 1].includes(a.drive.k - plan.all[i - 1].drive.k))
  }
  assert.equal(plan.all.at(-1)!.drive.k, paper.count)
  assert.throws(() => plan.sample(380.2))
})
test('Four grips touch both skins of their actual marked material nodes throughout the fold', () => {
  for (const i of [2, 7, 22, 46, 89, 133, 135, 137]) {
    const q = plan.at(i),
      p = vertices(paper.poles(q.drive.k))
    q.hands.forEach((h, j) => {
      const a = grips[j >> 1]
      const vertex = h.side === 1 ? a.row * 225 + a.col : a.col * 225 + a.row
      const skin0 = new V().fromArray(p, vertex * 3),
        skin1 = new V().fromArray(p, vertex * 3 + p.length / 2)
      close(h.point.distanceTo(skin0), 0.036)
      close(h.point.distanceTo(skin1), 0.036)
      for (const end of h.ends)
        close(Math.min(end.distanceTo(skin0), end.distanceTo(skin1)), rig.ball)
    })
  }
  for (const q of plan.nodes)
    for (const h of q.hands)
      for (const end of h.ends) {
        assert.ok(Math.abs(end.y - h.point.y) + 1.5 < 4.7 / 2)
        const g = grips[h.wing ? 0 : 1]
        assert.ok(Math.abs(end.x) + g.length > 65)
      }
})
test('No morph or slide on the half turn, and both receiving rims are covered before opening', () => {
  const a = plan.at(134)
  for (let j = 0; j <= 90; j++) {
    const b = plan.at(134 + j / 90)
    close(b.height, 128)
    close(b.drive.k, paper.count)
    const pts = b.hands.map((h) => world(b, h.point))
    close(pts[0].distanceTo(pts[2]), a.hands[0].point.distanceTo(a.hands[2].point))
    close(pts[0].y, a.hands[0].point.y)
  }
  const end = plan.at(137)
  close(end.angle, Math.PI)
  close(end.seat, 60.7)
  const rings = receivingRims(vertices(paper.poles(paper.count)), indices().all.array)
  rings.forEach((rim, j) =>
    rim.forEach((p) => {
      const stroke = (j ? 45 : 68.7) - p.z
      assert.ok(stroke > 0 && stroke < (j ? 1.2 : 2.5))
    }),
  )
  assert.ok(plan.at(138).hands[0].ends[1].z > end.hands[0].ends[1].z + 8.99)
})
test('All rendered tool centres follow checked affine trajectories except for the separate rigid turn', () => {
  for (const i of [1, 14, 18, 121, 241, 242, 245, 247, 276, 317, 363, 374, 376, 377, 378, 379]) {
    const a = turnParts(plan.sample(i)),
      b = turnParts(plan.sample(i + 1)),
      c = turnParts(plan.sample(i + 0.41))
    assert.equal(c.length, 166)
    c.forEach((p, j) => {
      for (const field of ['center', 'size'] as const)
        p[field].forEach((v, k) => close(v, 0.59 * a[j][field][k] + 0.41 * b[j][field][k]))
    })
  }
})
test('Turnover stop gates hold even across a skipped frame and include a failed rear support', () => {
  for (const [j, g] of gates.entries())
    for (const t of [-10, 0, times[g.at]])
      assert.deepEqual(advance(t, 60, j), { stop: true, time: times[g.at] })
  assert.equal(gates.at(-1)!.at, 9)
})
test('Grip force bounds cover all directions and respond to friction', () => {
  assert.equal(loads.grid, kami.gridHash)
  for (const [j, row] of loads.series.entries()) {
    assert.ok(row.lower <= row.upper && Math.max(...row.curve) <= row.upper)
    close(row.upper, Math.max(...row.curve) / Math.cos(Math.PI / (2 * loads.intervals)))
    if (j) assert.ok(row.upper < loads.series[j - 1].lower)
  }
})
