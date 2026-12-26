import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { envelope, hingeRange, obstruction } from './bounds.ts'
import { hash, load } from '../round/files.ts'
import { correct } from '../../src/physics/beak.ts'
import { adjust } from '../../src/physics/fan.ts'
import { fibers } from '../../src/physics/fibers.ts'
import { refine, type Plan } from '../../src/physics/round.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import history from '../../src/physics/history.json' with { type: 'json' }
import fan from '../../src/physics/fan.json' with { type: 'json' }
import joined from '../../src/physics/join.json' with { type: 'json' }
import beak from '../../src/physics/beak.json' with { type: 'json' }

function get(name: string, digest: string) {
  const data = readFileSync('public/physics/' + name + '.bin')
  assert.equal(hash(data), digest)
  return Uint8Array.from(gunzipSync(data)).buffer
}
const data = ([9, 17] as const).map((step) => {
  const raw = load(step)
  const source = step === 9 ? raw : correct(raw, get('beak', beak[0].beak.hash))
  const row = history.find((h) => h.step === step)!
  const original: number[][] = []
  const [before, after] = [fan, joined].map((set, i) => {
    const report = set.find((r) => r.step === step)!
    assert.equal(hash(JSON.stringify(plans[step])), report.refinement.planHash)
    const bytes = get((i ? 'join-' : 'fan-') + step, report.fan.hash)
    const motion = refine(adjust(source, step, bytes), plans[step] as Plan)
    if (!i)
      for (const s of motion.series)
        original.push(row.ids.flatMap((id) => Array.from(s.subarray(3 * id, 3 * id + 3))))
    const n = motion.frame(0).count
    const { min, max } = hingeRange(motion, row.faces)
    const { peak } = envelope(motion)
    const { fixed } = obstruction(motion)
    const points = fibers(motion.series, n)
    return {
      min,
      max,
      peak,
      edge: fixed.edge,
      forced: (Math.acos(fixed.dot) * 180) / Math.PI,
      points,
    }
  })
  console.log(
    step,
    before.min,
    after.min,
    after.max,
    after.peak,
    after.forced,
    after.points.peak.max,
  )
  assert.ok(after.max < before.min)
  assert.ok(after.peak < before.peak)
  assert.ok(after.points.peak.max < before.points.peak.max)
  return { step, before, after, original }
})
const path = 'src/physics/joint.json'
if (process.argv.includes('--record')) writeFileSync(path, JSON.stringify(data) + '\n')
else assert.deepEqual(data, JSON.parse(readFileSync(path, 'utf8')))
