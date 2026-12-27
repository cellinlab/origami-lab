// Secondary checks at intermediate section locations and on a finer length scale.
// Keep the samples fixed in material coordinates across both paths.
import assert from 'node:assert/strict'
import { loadSpace, loadSpaceSlip } from './readReform.ts'
import { spaceMesh } from '../../src/physics/space.ts'
import { probeStretch } from '../../src/physics/balance.ts'
import { history } from '../../src/physics/warp.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'
import { trials } from '../../src/physics/warpLaw.ts'

for (const [balanced, relaxed] of [
  [false, false],
  [true, false],
  [true, true],
]) {
  const flow = loadSpace(balanced),
    slip = loadSpaceSlip(balanced, relaxed)
  const rays = station(spaceMesh(flow), true, 0, 'dense')
  for (const t of [null, ...trials]) {
    const end = history(t ?? trials[0], flow, 'full', slip)[468]
    const rows = classify(rays, end, !!t)
    console.log(
      'terminal',
      balanced,
      relaxed,
      rows.filter((x) => x.match).length,
      Math.min(...rows.map((x) => x.gap)),
    )
    assert.equal(rows.length, 1681)
    assert.ok(rows.every((x) => x.match && x.gap > 0))
  }
  const at = probeStretch(history(trials[1], flow, 'full', slip)[468])
  let high = 0,
    low = Infinity,
    above = 0,
    below = 0,
    worst: number[] = [],
    short: number[] = []
  for (let i = 0; i < 320; i++)
    for (let j = 0; j < 240; j++) {
      const x = 16 + (i + 0.5) / 40,
        y = (j + 0.5) / 40
      const { low: u, high: v } = at(x, y)
      assert.ok(Number.isFinite(u + v))
      if (v > high) {
        high = v
        worst = [x, y]
      }
      if (u < low) {
        low = u
        short = [x, y]
      }
      if (u < 0.98) below++
      if (v > 1.02) above++
    }
  if (relaxed) {
    assert.equal(above, 0)
    assert.ok(low > 0.831 && high < 1.0191)
  }
  console.log({ balanced, relaxed, high, low, above, below, worst, short })
}
