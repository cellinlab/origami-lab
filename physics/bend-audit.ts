import { readFileSync } from 'node:fs'
import { crane } from '../src/models/crane/index.ts'
import { makeBends } from '../src/physics/bends.ts'
import { readTrajectory } from '../src/physics/playback.ts'
import report from '../src/physics/report.json' with { type: 'json' }
const data = readFileSync('public/physics/crane-071.bin')
const { times, pose } = await readTrajectory(Uint8Array.from(data).buffer, crane)
const bends = makeBends(crane, report.thicknessMm)
const results = report.adjusted.map(({ step }) => {
  let minRadius = Infinity,
    edge: number[] = [],
    worstAt = 0,
    most = 0
  const flagged = new Set<string>()
  for (const t of times) {
    if (t < step - 1 || t > step) continue
    const check = bends(pose(t))
    if (check.min < minRadius) {
      minRadius = check.min
      edge = check.edge
      worstAt = t
    }
    most = Math.max(most, check.flags.length)
    for (const e of check.flags) flagged.add(e.join())
  }
  return {
    step,
    distinct: flagged.size,
    most,
    minRadiusMm: +minRadius.toFixed(6),
    edge: edge.join('-'),
    worstAt,
  }
})
console.log(
  'Midpoint tangent-fillet screen at stored knots. Threshold (mm):',
  report.thicknessMm / 2,
)
console.table(results)
