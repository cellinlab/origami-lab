import { normalConflict } from '../fan/bounds.ts'
import assert from 'node:assert/strict'
import { throughRanges } from '../../src/physics/fibers.ts'
import { gauge, screen } from '../../src/physics/prefold.ts'
import type { Track } from '../../src/physics/path.ts'

// Count transitions between the same material ids. In particular, dropping
// below the limit for one instant does not count as staying below throughout.
export function compare(before: Track, after: Track) {
  const n = before.frame(0).count
  assert.equal(n, after.frame(0).count)
  assert.equal(before.count, after.count)
  const a = throughRanges(before.series, n)
  const b = throughRanges(after.series, n)
  const limit = gauge * (1 + screen)
  const cleared = a.filter((r) => r.min > limit + 1e-9 && b[r.i].max <= limit - 1e-9)
  const newlyOver = b.filter((r) => r.min > limit + 1e-9 && a[r.i].min <= limit + 1e-9)
  const worsened = b.filter((r) => r.max > limit + 1e-9 && a[r.i].max <= limit + 1e-9)
  assert.ok(cleared.length)
  const { i } = cleared.reduce((r, s) => (s.min > r.min ? s : r))
  const offset = 3 * (n + i)
  const conflict = normalConflict(after, screen)
  assert.ok(conflict.ids.every((i) => b[i].min > limit))
  assert.ok(conflict.ratio * gauge <= b[conflict.worst].min + 1e-9)
  return {
    conflict,
    cleared: cleared.length,
    newlyOver: newlyOver.length,
    worsened: worsened.length,
    before: a[i],
    after: b[i],
    original: before.series.map((row) => Array.from(row.subarray(offset, offset + 3))),
  }
}
