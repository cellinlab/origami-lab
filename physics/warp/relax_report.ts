// Hold the same paper labels at every pose. The 50 µm lattice is offset
// from fit_relax.py's integration nodes and stays clear of the cut rims.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { availableParallelism } from 'node:os'
import { readFileSync, writeFileSync } from 'node:fs'
import { loadSpace, loadSpaceSlip } from './readReform.ts'
import { probeStretch } from '../../src/physics/balance.ts'
import { history, type Stage } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'

function scan(stage: Stage) {
  const at = probeStretch(stage)
  let low = Infinity,
    high = -Infinity,
    above = 0,
    below = 0,
    squared = 0,
    n = 0
  let short: number[] = [],
    long: number[] = []
  for (let u = 0; u < 1260; u++)
    for (let v = 0; v <= u; v++) {
      const x = (u + 0.35) / 20,
        y = (v + 0.3) / 20,
        r = Math.hypot(x, y)
      if (y + 0.002 > x || r < 3.002 || r > 62.998) continue
      const { low: a, high: b } = at(x, y)
      if (a < low) {
        low = a
        short = [x, y]
      }
      if (b > high) {
        high = b
        long = [x, y]
      }
      if (a < 0.98) below++
      if (b > 1.02) above++
      squared += (a - 1) ** 2 + (b - 1) ** 2
      n++
    }
  assert.equal(n, 622623)
  assert.ok(Number.isFinite(squared))
  const fixed = (v: number) => Number(v.toFixed(8))
  return {
    frame: stage.frame,
    low: fixed(low),
    high: fixed(high),
    short,
    long,
    below,
    above,
    rms: fixed(Math.sqrt(squared / n)),
  }
}
type Row = ReturnType<typeof scan>
const arg = process.argv.indexOf('--part')
if (arg >= 0) {
  const [i, workers] = process.argv.slice(arg + 1).map(Number)
  const flow = loadSpace(true)
  const rows = [false, true].map((relax) =>
    history(trials[1], flow, 'full', loadSpaceSlip(true, relax))
      .slice(408)
      .filter((_, j) => j % workers === i)
      .map(scan),
  )
  console.log(JSON.stringify(rows))
} else {
  const workers = Math.min(8, availableParallelism())
  const parts = await Promise.all(
    Array.from({ length: workers }, async (_, i) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        process.argv[1],
        '--part',
        String(i),
        String(workers),
      ])
      return JSON.parse(stdout) as Row[][]
    }),
  )
  const rows = [0, 1].map((i) => parts.flatMap((a) => a[i]).sort((a, b) => a.frame - b.frame))
  for (const r of rows) {
    assert.deepEqual(
      r.map((x) => x.frame),
      Array.from({ length: 61 }, (_, i) => 408 + i),
    )
    console.log({
      above: r.reduce((n, x) => n + x.above, 0),
      below: r.reduce((n, x) => n + x.below, 0),
      low: Math.min(...r.map((x) => x.low)),
      high: Math.max(...r.map((x) => x.high)),
      rms: Math.sqrt(r.reduce((n, x) => n + x.rms ** 2, 0) / r.length),
      last: r.at(-1),
    })
  }
  const file = 'src/physics/sector.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(rows) + '\n')
  else assert.deepEqual(rows, JSON.parse(readFileSync(file, 'utf8')))
}
