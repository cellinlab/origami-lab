import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classify, reference } from '../physics/fan/identity.ts'
import report from '../src/physics/joinOrder.json' with { type: 'json' }

test('same packet swaps, reverse normals and a double crossing give different results', () => {
  const signs = [1, -1, 1, -1]
  const check = (ids: number[], faces: number[] = signs) => classify({ ids, faces }, signs)
  assert.ok(check([0, 1, 2, 3]).complete)
  assert.ok(check([0, 2, 1, 3]).reversed)
  assert.ok(check([0, 1, 2, 3], [-1, 1, 1, -1]).opposed)
  const curl = check([1, 1, 2, 2])
  assert.ok(!curl.reversed && curl.opposed && curl.repeated && !curl.complete)
  assert.throws(() => check([-1, 1, 2, 3]))
  assert.throws(() => check([0, 1], [-1]))
})

for (const row of report) {
  const { step, regions: r } = row
  test('step ' + step + ' checks crease regions against an ideal full-stack ray', () => {
    const ref = reference(step === 9 ? 9 : 17)
    assert.deepEqual(r.ref, ref)
    assert.equal(r.windows, row.mid.windows)
    assert.equal(r.reversed + r.unknown + r.end.inversions, 0)
    assert.ok(r.repeated > 0 && r.opposed > 0)
    const { trace, end } = r
    assert.equal(trace[0].l, 0)
    assert.equal(trace.at(-1)!.r, row.mid.intervals)
    for (const [j, state] of trace.entries()) {
      assert.ok(state.r > state.l)
      if (j) assert.equal(state.l, trace[j - 1].r)
      assert.ok(!classify(state, ref.signs).reversed)
    }
    assert.deepEqual(
      trace.at(-1)!.ids,
      end.center.hits.map((h) => h.id),
    )
    assert.deepEqual(
      trace.at(-1)!.faces,
      end.center.hits.map((h) => h.sign),
    )
    if (step === 9) {
      assert.deepEqual(ref.ids, ['LF2', 'LF1', 'LF0', 'LF4', 'LB4', 'LB0'])
      assert.equal(end.complete, 441)
      assert.equal(end.doubles + end.flips, 0)
      assert.equal(end.example, null)
    } else {
      assert.equal(end.complete, 0)
      assert.equal(end.doubles, 108)
      assert.equal(end.flips, 108)
      assert.deepEqual(trace.at(-1)!.ids, [0, 3, 4, 5, 10, 11, 12, 15])
      const other = end.example!
      assert.ok(other.x === -0.1 && other.y === 0)
      const [a, b] = other.hits
      assert.ok(a.id === b.id && a.sign === -b.sign)
      assert.ok(Math.hypot(a.uv[0] - b.uv[0], a.uv[1] - b.uv[1]) > 0.5)
      assert.ok(a.z - b.z > 0.4)
    }
  })
}
