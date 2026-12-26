import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync, execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { decode } from '../../src/physics/body.ts'
import { volumeStrain } from '../body/bulk.ts'
const root = '.work/prefold'
const cmd = root + '/sweep'
execFileSync('c++', [
  '-std=c++20',
  '-DNDEBUG',
  '-O3',
  '-Iphysics',
  'physics/body/audit.cpp',
  '-o',
  cmd,
])
const report = JSON.parse(readFileSync(root + '/manifest.json', 'utf8'))
assert.deepEqual(
  report.results.map((r: { step: number }) => r.step),
  [2, 3, 4, 5, 6],
)
for (const r of report.results) {
  const hash = createHash('sha256')
  const paths = Array.from(
    { length: r.intervals + 1 },
    (_, k) => root + '/' + r.step + '/decoded/' + k + '.bin',
  )
  const frames = paths.map((path) => {
    const data = readFileSync(path)
    hash.update(data)
    return decode(Uint8Array.from(data).buffer)
  })
  assert.equal(hash.digest('hex'), r.sha256)
  let lower = 1,
    upper = 1
  for (let k = 1; k < frames.length; k++) {
    const s = volumeStrain(frames[k - 1], frames[k])
    lower = Math.min(lower, s.min)
    upper = Math.max(upper, s.max)
  }
  const audit = spawnSync(cmd, paths, { encoding: 'utf8' })
  if (audit.status !== 0 && audit.status !== 1) throw Error(audit.stderr || String(audit.error))
  const rows = audit.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(rows.length, frames.length)
  let tested = 0,
    minGauge = Infinity,
    minJ = Infinity
  for (const row of rows) {
    assert.equal(row.failed + row.inverted + row.hinges + row.uncertain, 0)
    assert.equal(row.boundary, r.boundary)
    assert.ok(Math.max(...row.strain) < report.screen)
    tested += row.tested
    minGauge = Math.min(minGauge, row.gauge[0])
    minJ = Math.min(minJ, row.jacobian[0])
  }
  assert.ok(lower > 1 - report.screen && upper < 1 + report.screen && minJ > 0 && tested > 0)
  Object.assign(r, { tested, lower, upper, minGauge, minJ, accepted: audit.status === 0 })
  console.log(r)
}
writeFileSync(root + '/sweep.json', JSON.stringify(report, null, 2) + '\n')
const source = 'src/physics/prefold-check.json'
if (process.argv.includes('--record')) writeFileSync(source, JSON.stringify(report, null, 2) + '\n')
else {
  const saved = JSON.parse(readFileSync(source, 'utf8'))
  for (const [i, row] of report.results.entries()) {
    const ref = saved.results[i]
    assert.equal(row.step, ref.step)
    assert.equal(row.intervals, ref.intervals)
    assert.equal(row.boundary, ref.boundary)
    assert.equal(row.accepted, ref.accepted)
    for (const key of ['lower', 'upper', 'minGauge', 'minJ'])
      assert.ok(Math.abs(row[key] - ref[key]) < 1e-8)
  }
}
if (
  process.argv.includes('--accept') &&
  report.results.some((r: { accepted: boolean }) => !r.accepted)
) {
  console.error('Triangulated trajectory failed the minimum gauge criterion')
  process.exitCode = 1
}
