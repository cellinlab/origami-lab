import test from 'node:test'
import assert from 'node:assert/strict'
import { spaceMesh } from '../src/physics/space.ts'
import { loadSpace } from '../physics/warp/readReform.ts'
import { headroom } from '../src/line/cycle.ts'
import { advance, cursor, gates, key, marks, pieces, times, tools } from '../src/line/beak.ts'
const sheet = spaceMesh(loadSpace(true))
const cell = tools(sheet)
test('C17 starts with both heads clear and includes all approach and withdrawal strokes', () => {
  assert.deepEqual(
    marks.map((i) => key(i).k),
    [264, 264, 324, 384, 384, 408, 408, 468, 468],
  )
  assert.deepEqual(
    times.map((t) => cursor(t).index),
    marks,
  )
  assert.throws(() => cursor(-1))
  assert.throws(() => cell.read(212))
  for (let i = 1; i <= 211; i++) {
    const d = key(i).k - key(i - 1).k
    assert.ok(d === 0 || d === 1)
  }
  const approach = cell.node(0),
    closed = cell.node(3),
    back = cell.node(123),
    opened = cell.node(149)
  assert.equal(approach.pads[1].face.z - closed.pads[1].face.z, 3)
  assert.deepEqual(closed.jaws, back.jaws)
  assert.ok(Math.abs(opened.jaws[1].x - back.jaws[1].x - 14) < 1e-6)
  assert.ok(opened.pads[1].face.z - opened.pads[0].face.z > 12)
  assert.equal(opened.ball.y, 23)
})
test('The original 5 mm mount crosses the open sheet. The new stand clears it.', () => {
  const open = cell.mesh(408)
  let min = Infinity
  for (let i = 2; i < open.length; i += 3) min = Math.min(min, open[i])
  assert.ok(min + 5 < -7.78)
  assert.ok(min + headroom > 11.21 && min + headroom < 11.22)
})
test('The probe slides sideways, always pushes inwards and retracts without closing the remaining gap', () => {
  let last = cell.node(150),
    max = last.ball.x
  for (let i = 151; i <= 210; i++) {
    const q = cell.node(i)
    const v = last.point.clone().sub(q.point).normalize()
    assert.ok(Math.min(last.normal.dot(v), q.normal.dot(v)) > 0.89)
    assert.ok(Math.abs(q.ball.distanceTo(q.point) - 1.6) < 1e-8)
    assert.ok(Math.abs(q.ball.z - headroom) < 1e-8 && q.ball.y < last.ball.y)
    assert.ok(q.ball.y + 44 - 6 - 29 > 3.72)
    max = Math.max(max, q.ball.x)
    last = q
  }
  assert.ok(max > 11.92 && max < 11.93 && last.ball.x < 10.56)
  const release = cell.node(211)
  assert.equal(release.ball.y, 23)
  assert.deepEqual(release.pads, last.pads)
  assert.ok(release.pads[1].face.z - release.pads[0].face.z > 6)
})
test('Every display part follows the checked chord, including wrist, chuck and carriage', () => {
  for (const i of [0, 1, 2, 33, 63, 123, 124, 140, 149, 159, 181, 209, 210]) {
    const a = pieces(cell.node(i)),
      b = pieces(cell.node(i + 1)),
      mid = pieces(cell.read(i + 0.37))
    assert.equal(a.length, 42)
    mid.forEach((p, j) => {
      assert.equal(p.id, a[j].id)
      for (const v of ['a', 'b'] as const)
        assert.ok(p[v].distanceTo(a[j][v].clone().lerp(b[j][v], 0.37)) < 1e-6, p.id)
    })
  }
})
test('A failed C17 interlock holds even when a tick skips past the gate', () => {
  gates.forEach(({ at }, fault) => {
    for (const t of [0, times[at] - 0.2, times[at]])
      assert.deepEqual(advance(t, 30, fault), { t: times[at], halt: true })
    assert.equal(advance(times[at], 30, -1).halt, false)
  })
})
