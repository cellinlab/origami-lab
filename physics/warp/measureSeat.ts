import { loadFlow } from './readReform.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { classify, station } from '../../src/physics/warpLayers.ts'
import { history } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
import { materialLine } from '../../src/physics/warpProbe.ts'

const flow = loadFlow()
const m = warpMesh(flow, true)
const sections = Array.from({ length: 61 }, (_, k) => station(m, false, k))
for (const mode of ['bow', 'limited', 'full'] as const) {
  const stocks = trials.map((t) => history(t, flow, mode))
  for (const [id, state] of [null, ...stocks].entries()) {
    const counts = sections.map((r, i) => {
      const values = classify(r, (state ?? stocks[0])[264 + i], !!state)
      if (values.some((v) => !v.valid || v.order.length !== 8)) throw Error('missing layer at ' + i)
      return {
        count: values.filter((v) => v.match).length,
        gap: Math.min(...values.map((v) => v.gap)),
        cap: values.filter((v) => v.required !== null && v.required <= 0.02).length,
        worst: Math.max(...values.map((v) => v.required!)),
      }
    })
    console.log(
      mode,
      id,
      'min',
      Math.min(...counts.map((v) => v.count)),
      Math.min(...counts.map((v) => v.gap)),
      counts[0],
      counts[60],
    )
  }
  for (const n of [128, 512, 8192])
    for (const l of [5, 1, 'rim', 'cross'] as const) {
      const max = stocks[1]
        .slice(240, 409)
        .map((s) => ({ k: s.frame, peak: materialLine(s, l, true, n).peak }))
        .reduce((a, b) => (a.peak > b.peak ? a : b))
      console.log(mode, n, l, max)
    }
  if (process.argv.includes('--scan'))
    for (const [a, b] of [
      [241, 264],
      [265, 324],
    ])
      console.log(mode, a, b, scanBends(stocks[1], a, b))
}
