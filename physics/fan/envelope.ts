import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { envelope } from './bounds.ts'
import { hash, load } from '../round/files.ts'
import { correct } from '../../src/physics/beak.ts'
import { adjust } from '../../src/physics/fan.ts'
import { refine, type Plan } from '../../src/physics/round.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import beak from '../../src/physics/beak.json' with { type: 'json' }
const data = ([9, 17] as const).map((step) => {
  const plan = plans[step] as Plan
  const raw = load(step)
  const base = readFileSync('public/physics/beak.bin')
  assert.equal(hash(base), beak[0].beak.hash)
  const old = step === 9 ? raw : correct(raw, Uint8Array.from(gunzipSync(base)).buffer)
  const data = readFileSync('public/physics/fan-' + step + '.bin')
  const current = adjust(old, step, Uint8Array.from(gunzipSync(data)).buffer)
  const before = envelope(refine(old, plan))
  const after = envelope(refine(current, plan))
  console.log(
    step,
    before.peak,
    before.above,
    after.peak,
    after.above,
    'worst span',
    after.span,
    after.edge,
  )
  return { step, hash: hash(data), before, after }
})
const path = 'src/physics/envelopes.json'
if (process.argv.includes('--record')) writeFileSync(path, JSON.stringify(data) + '\n')
else {
  const saved: typeof data = JSON.parse(readFileSync(path, 'utf-8'))
  for (const [i, row] of data.entries()) {
    assert.equal(row.hash, saved[i].hash)
    for (const key of ['before', 'after'] as const) {
      const a = row[key],
        b = saved[i][key]
      assert(Math.abs(a.peak - b.peak) < 1e-8)
      assert.deepEqual({ ...a, peak: 0, curve: [] }, { ...b, peak: 0, curve: [] })
      assert.equal(a.curve.length, b.curve.length)
      a.curve.forEach((v, j) => assert(Math.abs(v - b.curve[j]) < 1e-8))
    }
  }
}
