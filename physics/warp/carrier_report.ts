import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { loadCarrier, loadCarrierSlip, loadFlow, loadSlip } from './readReform.ts'
import { history } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { chordMap } from '../../src/physics/plyMap.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
import { opened } from '../../src/physics/tuckMesh.ts'
import { classify, station } from '../../src/physics/warpLayers.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'

const flow = loadFlow(),
  next = loadCarrier(),
  fitted = loadCarrierSlip()
const lines = station(warpMesh(next), true)
for (const stock of [null, ...trials]) {
  const stages = history(stock ?? trials[0], next, 'limited', fitted)
  const section = classify(lines, stages.at(-1)!, !!stock)
  assert.equal(section.length, 121)
  assert.ok(section.every((r) => r.match && r.gap > 0))
  console.log('layer order', section.length, Math.min(...section.map((r) => r.gap)))
}
const output = [
  history(trials[1], flow, 'limited'),
  history(trials[1], flow, 'limited', loadSlip()),
  history(trials[1], next, 'limited', fitted),
].map((stages) => {
  const series = stages.slice(opened).map((stage) => {
    const ends = chordMap(stage),
      via = chordMap(stage, true)
    const { low, high, det } = scanBends(stages, stage.frame, stage.frame)
    assert.equal(ends.count, 209418)
    assert.equal(via.count, ends.count)
    assert.ok(via.over >= ends.over && det > 0)
    return { over: [ends.over, via.over], low: +low.toFixed(6), high: +high.toFixed(6) }
  })
  console.log(
    series.at(-1),
    series.reduce((s, v) => s + v.over[1], 0),
  )
  return series
})
const file = 'src/physics/carrierProbe.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(output, null, 0) + '\n')
else assert.deepEqual(output, JSON.parse(readFileSync(file, 'utf8')))
