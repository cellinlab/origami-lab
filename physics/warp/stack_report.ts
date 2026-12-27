// Compare deformation at identical geometric sites. Probe the two
// limits separately at a sliding interface. A difference across plies
// would read the slip jump as a bulk shear strain.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { availableParallelism } from 'node:os'
import { readFileSync, writeFileSync } from 'node:fs'
import { loadSpace, loadSpaceSlip } from './readReform.ts'
import { history, sourceAt, fieldAt, type Stage } from '../../src/physics/warp.ts'
import { stack, resolved, plies } from '../../src/physics/shearStack.ts'
import { strain } from '../../src/physics/warpProbe.ts'
import { trials, h } from '../../src/physics/warpLaw.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'
import { spaceMesh } from '../../src/physics/space.ts'
const { min, max, abs, cos, sin } = Math

function scan(s: Stage, mesh: ReturnType<typeof spaceMesh>, dense = false) {
  const frame = s.frame,
    c = stack(s)
  const slices = Array.from({ length: plies }, (_, i) => {
    const l = i - c.mid,
      a = resolved(s, l, c)
    return { l, a, map: fieldAt(a) }
  })
  let low = 1,
    high = 1,
    det = 1,
    n = 0,
    over = 0,
    jump = 0,
    margin = 1
  let short: number[] = [],
    long: number[] = []
  for (let u = 0; u < (dense ? 240 : 25); u++) {
    const r = dense ? 3 + (u + 0.5) / 4 : 3.05 + (u * 59.9) / 24
    const { x, ks, at, d } = c.ring(r)
    for (let j = 1; j < x.length; j++) {
      for (const t of dense || ks[j] ? [0.005, 0.5, 0.995] : [0.5]) {
        const theta = x[j - 1] + t * (x[j] - x[j - 1])
        const X = r * cos(theta),
          Y = r * sin(theta)
        let last = 0
        for (const ply of slices) {
          const [v, g] = at(j, ply.l, d[j] * t)
          if (ply.l !== -c.mid) jump = max(jump, abs(v - last))
          margin = min(margin, 1 + g)
          last = v
          for (const side of [-1, 1]) {
            const z = ((2 * ply.l + side) * h) / plies
            const q = sourceAt(ply.a, { x: X, y: Y, z }, true)
            const v = strain(ply.map, q, true, dense ? 5e-7 : 1e-6)
            if (v.low < low) {
              low = v.low
              short = [r, j, t, ply.l, side]
            }
            if (v.high > high) {
              high = v.high
              long = [r, j, t, ply.l, side]
            }
            det = min(det, v.det)
            over += Number(v.low < 0.98 || v.high > 1.02)
            n++
          }
        }
      }
    }
  }
  assert(margin >= 1 - c.bound - 1e-10 && det > 0 && low > 0 && Number.isFinite(high))
  let rays = 0,
    wrong = 0
  if ((frame >= 264 && frame <= 324) || frame === 468) {
    const lines =
      frame === 468
        ? station(mesh, true, 0, 'dense')
        : [...station(mesh, false, frame - 264), ...station(mesh, false, frame - 264, true)]
    const rows = classify(lines, resolved(s, undefined, c), true)
    rays = rows.length
    wrong = rows.filter((x) => !x.match).length
  }
  return {
    frame,
    low,
    high,
    short,
    long,
    det,
    n,
    over,
    margin,
    guarantee: 1 - c.bound,
    jump,
    rays,
    wrong,
  }
}
type Row = ReturnType<typeof scan>
const arg = process.argv.indexOf('--part')
const dense = process.argv.includes('--refine')
if (dense && arg < 0) {
  const rows = await Promise.all(
    [96, 264, 324, 468].map(async (k) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        process.argv[1],
        '--refine',
        '--part',
        String(k),
        '469',
      ])
      const [row] = JSON.parse(stdout) as Row[]
      assert.equal(row.frame, k)
      return row
    }),
  )
  const file = 'src/physics/stackFine.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(rows) + '\n')
  else assert.deepEqual(rows, JSON.parse(readFileSync(file, 'utf8')))
  for (const row of rows) console.log(JSON.stringify(row))
} else if (arg >= 0) {
  const [i, n] = process.argv.slice(arg + 1).map(Number),
    flow = loadSpace(true),
    mesh = spaceMesh(flow)
  const stages = history(trials[1], flow, 'full', loadSpaceSlip(true, true))
  const rows = stages.filter(({ frame }) => frame % n === i).map((s) => scan(s, mesh, dense))
  console.log(JSON.stringify(rows))
} else {
  const n = min(12, availableParallelism())
  const parts = await Promise.all(
    Array.from({ length: n }, async (_, i) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        process.argv[1],
        '--part',
        String(i),
        String(n),
      ])
      return JSON.parse(stdout) as Row[]
    }),
  )
  const rows = parts.flat().sort((a, b) => a.frame - b.frame)
  assert.deepEqual(
    rows.map((a) => a.frame),
    Array.from({ length: 469 }, (_, i) => i),
  )
  const file = 'src/physics/stack.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(rows) + '\n')
  else assert.deepEqual(rows, JSON.parse(readFileSync(file, 'utf8')))
  console.log(
    'rays',
    rows.reduce((n, a) => n + a.rays, 0),
    'wrong',
    rows.reduce((n, a) => n + a.wrong, 0),
  )
  console.log(
    min(...rows.map((x) => x.low)),
    max(...rows.map((x) => x.high)),
    min(...rows.map((x) => x.det)),
    rows.reduce((n, x) => n + x.over, 0),
    rows.reduce((n, x) => n + x.n, 0),
  )
}
