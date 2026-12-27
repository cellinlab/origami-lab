import { history } from '../../src/physics/warp.ts'
import { trials, h, release, necessaryDeviation } from '../../src/physics/warpLaw.ts'
import { watch, envelope } from '../../src/physics/warpProbe.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'
import { screen } from '../../src/physics/prefold.ts'
const lab = warpMesh()
const before = station(lab, false),
  after = station(lab, true)
for (const stock of [null, ...trials]) {
  const stages = history(stock ?? trials[0])
  const active = !!stock
  console.log(stock ?? 'fixed')
  for (const k of [72, 96, 264, 324, 408, 468]) {
    const stage = stages[k]
    const data = watch(stage, active)
    const b = stage.zones[5]
    const e = envelope(b, stock ? b.u : 0)
    console.log(k, {
      slipAmplitude: stock ? b.u : 0,
      span: [Math.min(...data.map((a) => a.lo)), Math.max(...data.map((a) => a.hi))],
      full: [Math.min(...data.map((a) => a.low)), Math.max(...data.map((a) => a.high))],
      det: data.map((a) => a.det),
      straightOnly: [e.low, e.high],
      freeTrialDeg: stock ? (release(b, stock).angle * 180) / Math.PI : 0,
    })
  }
  for (const [lines, k] of [
    [before, 264],
    [after, 468],
  ] as const) {
    const results = classify(lines, stages[k], active)
    const ok = results.filter((a) => a.match)
    console.log(
      k,
      ok.length,
      'of',
      results.length,
      'min gap',
      Math.min(...ok.map((a) => a.gap)),
      results.flatMap((a, i) => (i && a.order === results[i - 1].order ? [] : [i + ' ' + a.order])),
    )
  }
  const all = stages.flatMap((s) => s.zones)
  console.log({
    minSlope: !active ? 1 : Math.min(...all.map((b) => 1 - (2 * h * Math.abs(b.u)) / b.width)),
    peakShift: active ? h * Math.max(...all.map((b) => Math.abs(b.u))) : 0,
    residual: !active ? null : Math.max(...all.map((b) => b.residual)),
    lowerBound: necessaryDeviation(stages[96].zones[5]),
    necessaryRadius: h / screen - (4 * h) / Math.PI,
  })
}
