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
import { chart, laminated } from '../../src/physics/laminate.ts'
import { strain } from '../../src/physics/warpProbe.ts'
import { trials, h } from '../../src/physics/warpLaw.ts'
import { station, classify } from '../../src/physics/warpLayers.ts'
import { spaceMesh } from '../../src/physics/space.ts'
const { min, max, abs, cos, sin } = Math
function scan(s: Stage, mesh: ReturnType<typeof spaceMesh>, dense = false) {
  const frame = s.frame,
    c = chart(s)
  const plies = ([-1, 0, 1] as const).map((j) => {
    const a = laminated(s, j, c)
    return { a, j, map: fieldAt(a) }
  })
  const old = fieldAt(s)
  const stats = [0, 1].map(() => ({ low: 1, high: 1, det: 1, over: 0, n: 0 }))
  let jump = 0,
    margin = 1
  for (let u = 0; u < (dense ? 240 : 25); u++) {
    const r = dense ? 3 + (u + 0.5) / 4 : 3.05 + (u * 59.9) / 24
    const { x, f, ks } = c.ring(r)
    for (let j = 1; j < x.length; j++) {
      jump = max(jump, (abs(f[j]) * 2 * h) / 3)
      margin = min(margin, 1 - (abs(f[j] - f[j - 1]) * 2 * h) / (3 * r * (x[j] - x[j - 1])))
      for (const t of dense || ks[j] ? [0.005, 0.5, 0.995] : [0.5]) {
        const theta = x[j - 1] * (1 - t) + x[j] * t
        for (const ply of plies)
          for (const side of [-1, 1]) {
            const p = { x: r * cos(theta), y: r * sin(theta), z: ((2 * ply.j + side) * h) / 3 }
            for (const [i, entry] of stats.entries()) {
              const q = sourceAt(i ? ply.a : s, p, true)
              const { low, high, det } = strain(i ? ply.map : old, q, true, dense ? 5e-7 : 1e-6)
              assert(low > 0 && det > 0 && Number.isFinite(high))
              entry.low = min(entry.low, low)
              entry.high = max(entry.high, high)
              entry.det = min(entry.det, det)
              entry.over += Number(low < 0.98 || high > 1.02)
              entry.n++
            }
          }
      }
    }
  }
  assert(margin >= 0.2 - 1e-12)
  let rays = 0,
    wrong = 0
  if ((frame >= 264 && frame <= 324) || frame === 468) {
    const lines =
      frame === 468
        ? station(mesh, true, 0, 'dense')
        : [...station(mesh, false, frame - 264), ...station(mesh, false, frame - 264, true)]
    const rows = classify(lines, laminated(s, undefined, c), true)
    rays = rows.length
    wrong = rows.filter((x) => !x.match).length
  }
  return { frame, stats, jump, margin, rays, wrong }
}
type Row = ReturnType<typeof scan>
const arg = process.argv.indexOf('--part')
if (process.argv.includes('--refine')) {
  const flow = loadSpace(true),
    mesh = spaceMesh(flow)
  const stages = history(trials[1], flow, 'full', loadSpaceSlip(true, true))
  const rows = [96, 264, 324, 468].map((k) => scan(stages[k], mesh, true))
  const file = 'src/physics/laminateFine.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(rows) + '\n')
  else assert.deepEqual(rows, JSON.parse(readFileSync(file, 'utf8')))
  for (const row of rows) console.log(JSON.stringify(row))
} else if (arg >= 0) {
  const [i, n] = process.argv.slice(arg + 1).map(Number),
    flow = loadSpace(true),
    mesh = spaceMesh(flow)
  const stages = history(trials[1], flow, 'full', loadSpaceSlip(true, true))
  const rows = stages.filter(({ frame }) => frame % n === i).map((s) => scan(s, mesh))
  console.log(JSON.stringify(rows))
} else {
  const n = min(8, availableParallelism())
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
  const file = 'src/physics/laminate.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(rows) + '\n')
  else assert.deepEqual(rows, JSON.parse(readFileSync(file, 'utf8')))
  console.log(
    'rays',
    rows.reduce((n, a) => n + a.rays, 0),
    'wrong',
    rows.reduce((n, a) => n + a.wrong, 0),
  )
  for (const i of [0, 1]) {
    const a = rows.map((x) => x.stats[i])
    console.log(
      i,
      min(...a.map((x) => x.low)),
      max(...a.map((x) => x.high)),
      min(...a.map((x) => x.det)),
      a.reduce((n, x) => n + x.over, 0),
      a.reduce((n, x) => n + x.n, 0),
    )
  }
}
