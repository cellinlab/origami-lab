import assert from 'node:assert/strict'
import {
  broad,
  broadSteps,
  takeUp,
  flankEnd,
  overAt,
  tightenBounds,
  rejoin,
  returnReading,
  sweepBounds,
  edgeLimit,
} from '../../src/physics/loose.ts'
import { screen } from '../../src/physics/prefold.ts'
import { readMarks, oldTurn } from '../../src/physics/spineProbe.ts'
const c = Math.cos(Math.PI / 8),
  s = Math.sin(Math.PI / 8)
console.log('wide sweep bounds', sweepBounds(), 'offset floor', edgeLimit())
for (const v of sweepBounds()) assert(v.min > 1 - screen && v.max < 1 + screen)
for (const i of [
  0,
  24,
  25,
  48,
  72,
  73,
  96,
  flankEnd,
  ...overAt.flatMap((k) => [k - 1, k]),
  rejoin,
]) {
  const w = returnReading(i)
  const p = readMarks(w.at)
  console.log(
    i,
    'centre, marks, front offset',
    w.centerStrain,
    p.compression,
    p.extension,
    w.folded ? w.lateral : 'open',
  )
}
const base = broad(broadSteps)
const r0 = (2 * base.w0) / Math.PI
const rear = r0 * Math.cos(base.mid / r0) + 2 * c * (base.far + base.w / 2) - (base.w0 - base.mid)
console.log('rear projected offset', rear)
assert(rear >= edgeLimit().worse)
// The sufficient separation tests are affine in the amount of width
// left. Test both endpoints. The small-y exception is bounded separately.
for (const k of [broadSteps, broadSteps + takeUp]) {
  const { mid, w0, start, far, w } = broad(k)
  const e = mid + w0,
    b = w0 - mid
  assert(far > (c - s) * b && start >= 0.29)
  assert(e <= 1.361 && e < 0.966 + (w - 3.55) * 0.145)
  assert(c * (2 * start + w) > e && c * (2 * far + w) > b)
}
const detailed = tightenBounds()
console.log('take-up coarse', tightenBounds(48), 'refined', detailed)
assert(detailed.min > 0 && detailed.wall > 0.9979)
const last = oldTurn(60)
if (
  process.argv.includes('--accept') &&
  (last.compression > screen || last.extension > screen || returnReading(rejoin).maxStrain > screen)
) {
  console.error(
    'REJECT: return tightened beyond screen and the final beak retains excess deformation',
  )
  process.exitCode = 1
}
