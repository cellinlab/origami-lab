import { loadFlow } from './readReform.ts'
import { history, fieldAt, type Stage } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { strain, materialLine, middleChord } from '../../src/physics/warpProbe.ts'
import { director } from '../../src/physics/spineMesh.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'

const flow = loadFlow()
const updated = history(trials[1], flow)
const baseline = history(trials[1])

// Probe the original paper with a grid independent of the fit. Split by
// opened ply depth, excluding curved returns (scanned separately).
function grid(stage: Stage) {
  const map = fieldAt(stage)
  const rows = Array.from({ length: 4 }, () => ({ n: 0, ok: 0, sum: 0, lo: 1, hi: 1 }))
  for (let i = 0; i < 140; i++)
    for (let j = -280; j < 280; j++) {
      const x = 14 + (i + 0.5) / 10,
        y = (j + 0.5) / 10
      if (Math.abs(y) > x - 0.01) continue
      const p = { x, y, z: 0 }
      const { point, n } = director(p)
      const k = Math.round(-point[2] / 0.084)
      if (Math.abs(n[2]) < 1 - 1e-9 || Math.abs(point[2] + 0.084 * k) > 1e-8) continue
      const { lo, hi, det } = strain(map, p)
      if (!(det > 0 && lo > 0 && Number.isFinite(hi)))
        throw Error(JSON.stringify({ p, lo, hi, det }))
      const row = rows[k]
      row.n++
      if (lo >= 0.98 && hi <= 1.02) row.ok++
      row.sum += (lo - 1) ** 2 + (hi - 1) ** 2
      row.lo = Math.min(lo, row.lo)
      row.hi = Math.max(hi, row.hi)
    }
  return rows.map(({ n, ok, sum, lo, hi }) => ({ n, ok, rms: Math.sqrt(sum / n), lo, hi }))
}
for (const stages of [baseline, updated]) {
  console.log(stages === updated ? 'revised' : 'baseline')
  for (const l of [1, 5, 'rim', 'cross'] as const)
    for (const [a, b] of [
      [264, 384],
      [385, 408],
      [409, 468],
    ]) {
      const data = stages.slice(a, b + 1).map((s) => {
        const { total, peak } = materialLine(s, l)
        return [s.frame, middleChord(s, l).distance, total, peak]
      })
      console.log(
        l,
        a,
        b,
        'end',
        data.at(-1),
        'peaks',
        [1, 2, 3]
          .map((i) => data.reduce((r, v) => (v[i] > r[i] ? v : r)))
          .map((v, j) => [v[0], v[j + 1]]),
      )
    }
  console.table(grid(stages[468]))
}
const lab = warpMesh(flow)
for (const end of [false, true]) {
  const rows = station(lab, end)
  for (const stock of [null, ...trials]) {
    const read = classify(rows, history(stock ?? trials[0], flow)[end ? 468 : 264], !!stock)
    console.log(
      end ? 'after' : 'before',
      stock,
      read.filter((r) => r.match).length,
      read[end ? 60 : 50].order,
      Math.min(...read.map((r) => r.gap)),
    )
  }
}
if (process.argv.includes('--scan'))
  for (const [a, b] of [
    [265, 324],
    [409, 468],
  ])
    console.log(a, b, scanBends(updated, a, b))
