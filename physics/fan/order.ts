import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { hash, load } from '../round/files.ts'
import { correct } from '../../src/physics/beak.ts'
import { adjust } from '../../src/physics/fan.ts'
import { refine, type Plan } from '../../src/physics/round.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import fan from '../../src/physics/fan.json' with { type: 'json' }
import beak from '../../src/physics/beak.json' with { type: 'json' }
import { identity } from './identity.ts'
import { compareLayers } from './layers.ts'

import { compare } from '../directors/compare.ts'
import { directors } from '../../src/physics/directors.ts'
const fitted = process.argv.includes('--directors')
const joined = fitted || process.argv.includes('--join')
const prefix = joined ? 'join-' : 'fan-'
const report: ((typeof fan)[number] & { directors?: { hash: string } })[] = joined
  ? JSON.parse(
      readFileSync(fitted ? 'src/physics/directors.json' : 'src/physics/join.json', 'utf8'),
    )
  : fan
const data = ([9, 17] as const).map((step) => {
  const prior = load(step)
  const patch = (name: string, digest: string) => {
    const bytes = readFileSync('public/physics/' + name + '.bin')
    assert.equal(hash(bytes), digest)
    return Uint8Array.from(gunzipSync(bytes)).buffer
  }
  const base = step === 9 ? prior : correct(prior, patch('beak', beak[0].beak.hash))
  const check = report.find((v) => v.step === step)!
  const plan = plans[step] as Plan
  assert.equal(hash(JSON.stringify(plan)), check.refinement.planHash)
  const refined = refine(adjust(base, step, patch(prefix + step, check.fan.hash)), plan)
  const track = fitted
    ? directors(refined, step, patch('directors-' + step, check.directors!.hash))
    : refined
  const probe = joined ? identity(step, track) : undefined
  const mid = compareLayers(step, track, false, probe?.observe)
  const result = {
    step,
    mid,
    ...(fitted ? { pairs: compare(refined, track) } : {}),
    skin: compareLayers(step, track, true),
    ...(probe ? { regions: probe.report() } : {}),
  }
  if (result.regions) {
    const { windows, repeated, reversed, opposed, unknown, end } = result.regions
    console.log({
      step,
      windows,
      repeated,
      reversed,
      opposed,
      unknown,
      end: { ...end, center: null, example: end.example?.x },
    })
    assert.equal(windows, mid.windows)
    assert.equal(unknown + reversed + end.inversions, 0)
  }
  for (const { center, ...row } of [result.mid, result.skin]) {
    console.log(JSON.stringify(row), center.length)
    assert.ok(row.witness)
    assert.equal(row.wrong + row.unknown, 0)
  }
  assert.deepEqual(result.mid.center.at(-1)!.tags, check.sample.end.center)
  return result
})
const path = fitted
  ? 'src/physics/directorOrder.json'
  : joined
    ? 'src/physics/joinOrder.json'
    : 'src/physics/order.json'
if (process.argv.includes('--record')) writeFileSync(path, JSON.stringify(data) + '\n')
else assert.deepEqual(data, JSON.parse(readFileSync(path, 'utf8')))
