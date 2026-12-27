import assert from 'node:assert/strict'
import { loadSpace, loadSpaceSlip, loadCarrier, loadCarrierSlip } from './readReform.ts'
import { spaceMesh } from '../../src/physics/space.ts'
import { history } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
import { materialLine, skinGauges } from '../../src/physics/warpProbe.ts'
import { chordMap } from '../../src/physics/plyMap.ts'
const relax = process.argv.includes('--relax')
const balance = relax || process.argv.includes('--balance')
const flow = loadSpace(balance),
  f = spaceMesh(flow),
  slip = loadSpaceSlip(balance, relax)
const s = history(trials[1], flow, 'full', slip)
console.log('control bounds', slip.bound, slip.maxShift)
for (const staggered of [false, true])
  for (const end of [true, false]) {
    const rays = Array.from({ length: end ? 1 : 61 }, (_, i) => station(f, end, i, staggered))
    for (const stock of [null, ...trials]) {
      const seq = history(stock ?? trials[0], flow, 'full', slip)
      const all = rays.flatMap((r, i) => classify(r, seq[end ? 468 : 264 + i], !!stock))
      console.log(
        end ? 'terminal' : 'precrease',
        all.filter((r) => r.match).length,
        all.length,
        Math.min(...all.map((r) => r.gap)),
      )
      assert.ok(all.every((r) => r.match && r.gap > 0))
    }
  }
const old = history(trials[1], loadCarrier(), 'limited', loadCarrierSlip())
for (const g of [skinGauges(s[408]), skinGauges(old[408])]) {
  for (const k of [96, 408, 468]) {
    console.log(
      k,
      'lengths',
      g.map((v) => materialLine(s[k], v, true, 8192).total),
    )
  }
}
for (let g of [5, 1, 'rim', 'cross'] as const) {
  let max = -Infinity,
    w = -1
  for (let k = 240; k <= 324; k++) {
    const m = materialLine(s[k], g, true, 512)
    if (m.peak > max) {
      max = m.peak
      w = k
    }
  }
  console.log('max over 512 subintervals', g, max, w, materialLine(s[w], g, true, 8192).peak)
}
if (process.argv.includes('--all')) {
  for (const [a, b] of [
    [0, 96],
    [97, 240],
    [241, 264],
    [265, 324],
    [325, 408],
    [409, 468],
  ]) {
    const { count, low, high, det, min, max } = scanBends(s, a, b)
    console.log('bend', a, b, count, low, high, det, min?.frame, max?.frame)
  }
}
for (const via of [false, true]) {
  const stats = s.slice(408).map((stage) => {
    const { worst, over, count } = chordMap(stage, via)
    assert.equal(count, 209418)
    return { worst, over, frame: stage.frame }
  })
  if (balance) assert.ok(stats.every((r) => r.over === 0))
  console.log(
    'via middle',
    via,
    'first',
    stats.find((r) => r.over)?.frame,
    'total',
    stats.reduce((n, r) => n + r.over, 0),
    'max',
    Math.max(...stats.map((r) => r.worst.distance)),
    stats.at(-1),
  )
}
