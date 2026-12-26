import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { correct } from '../../src/physics/beak.ts'
import { adjust } from '../../src/physics/fan.ts'
import { refine, type Plan } from '../../src/physics/round.ts'
import { makeTrack } from '../../src/physics/path.ts'
import { fibers } from '../../src/physics/fibers.ts'
import beak from '../../src/physics/beak.json' with { type: 'json' }
import { obstruction } from './bounds.ts'
import { minimumRatio } from '../path/witness.ts'
import { gauge, screen } from '../../src/physics/prefold.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import reports from '../../src/physics/fan.json' with { type: 'json' }
import { hash, load, save } from '../round/files.ts'
const root = '.work/thickness'
mkdirSync(root, { recursive: true })
const sweep = root + '/sweep'
execFileSync(process.env.CXX || 'c++', [
  '-std=c++20',
  '-O3',
  '-DNDEBUG',
  '-Iphysics',
  'physics/body/audit.cpp',
  '-o',
  sweep,
])
for (const step of [9, 17] as const) {
  const data = reports.find((r) => r.step === step)!
  const read = (name: string) => {
    const bytes = readFileSync('public/physics/' + name + '.bin')
    return { hash: hash(bytes), patch: Uint8Array.from(gunzipSync(bytes)).buffer }
  }
  const patch = read('fan-' + step)
  assert.equal(patch.hash, data.fan.hash)
  const base = load(step)
  const edit = step === 17 ? read('beak') : null
  if (edit) assert.equal(edit.hash, beak[0].beak.hash)
  const prior = edit ? correct(base, edit.patch) : base
  const plan = plans[step] as Plan
  assert.equal(hash(JSON.stringify(plan)), data.refinement.planHash)
  const result = refine(adjust(prior, step, patch.patch), plan)
  const frame = result.frame(0),
    n = frame.count
  const witness = fibers(result.series, n)
  console.log(step, witness, frame.u[witness.fixed.i])
  const proof = obstruction(result)
  const fixed = proof.fixed
  const ratio = minimumRatio(fixed.dot)
  assert.ok(ratio > 1 + screen)
  console.log({
    fixed,
    ratio,
    angle: (Math.acos(fixed.dot) * 180) / Math.PI,
    projection: gauge / ratio,
  })
  // Keep the mid-surface and every through-sheet direction. Change just
  // the lengths in saved poses. This is an experiment, never a fallback.
  const rows = result.series.map((source) => {
    const row = source.slice()
    for (let j = 3 * n; j < 6 * n; j += 3) {
      const scale = gauge / (2 * Math.hypot(row[j], row[j + 1], row[j + 2]))
      for (let k = j; k < j + 3; k++) row[k] *= scale
    }
    return row
  })
  const sample = { ...frame, d: frame.d.map((d) => d.clone().setLength(gauge / 2)) }
  const files = save(makeTrack(sample, rows, 0), step, root)
  const spans = files.length - 1,
    width = Math.ceil(spans / 6)
  const batches = await Promise.all(
    Array.from({ length: Math.ceil(spans / width) }, async (_, i) => {
      const first = i * width,
        last = Math.min(spans, first + width)
      const output = await promisify(execFile)(sweep, files.slice(first, last + 1), {
        encoding: 'utf8',
      }).catch((e) => {
        if (e.code !== 1) throw e
        return { stdout: String(e.stdout) }
      })
      const lines = output.stdout
        .trim()
        .split('\n')
        .map((s: string) => JSON.parse(s))
      assert.equal(lines.length, last - first + 1)
      return lines.slice(1)
    }),
  )
  const intervals = batches.flat()
  assert.equal(intervals.length, spans)
  const summary = {
    step,
    spans,
    failed: 0,
    uncertain: 0,
    hinges: 0,
    inverted: 0,
    below: 0,
    min: Infinity,
    max: 0,
  }
  for (const r of intervals) {
    for (const key of ['failed', 'uncertain', 'hinges', 'inverted'] as const)
      if (r[key]) summary[key]++
    if (r.gauge[0] < gauge) summary.below++
    summary.min = Math.min(summary.min, r.gauge[0])
    summary.max = Math.max(summary.max, r.gauge[1])
  }
  writeFileSync(
    root + '/' + step + '/audit.json',
    JSON.stringify({ witness, proof, summary, intervals }, null, 2),
  )
  console.log(summary)
  assert.equal(summary.below, spans, 're-evaluate the rejected constant-length trial')
}
