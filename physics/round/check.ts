import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { refine, type Plan } from '../../src/physics/round.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import rows from '../../src/physics/rounds.json' with { type: 'json' }
import { hash, load } from './files.ts'
import { wedgeCheck } from './wedge.ts'
const reports = ([9, 17] as const).map((step) => {
  const plan = plans[step] as Plan
  const row = rows.find((r) => r.step === step)!
  assert.equal(hash(JSON.stringify(plan)), row.refinement.planHash)
  const track = refine(load(step), plan)
  const result = wedgeCheck(track)
  assert(result.jacobian[0] > 0)
  assert(result.peak >= row.sweep.director / 0.071 - 1e-9)
  const entry = { step, ...result }
  console.log(entry)
  return entry
})
const file = 'src/physics/wedges.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(reports, null, 2) + '\n')
else {
  const prior: typeof reports = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(prior.length, reports.length)
  for (const [i, r] of reports.entries()) {
    assert(Math.abs(r.peak - prior[i].peak) < 1e-9)
    for (const side of [0, 1]) assert(Math.abs(r.jacobian[side] - prior[i].jacobian[side]) < 1e-9)
    assert.deepEqual({ ...r, peak: 0, jacobian: [] }, { ...prior[i], peak: 0, jacobian: [] })
  }
}
