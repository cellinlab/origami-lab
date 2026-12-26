import { volumeStrain } from './bulk.ts'
import { strict as assert } from 'node:assert'
import { layerCheck } from './layers.ts'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { decode, bodyMotion, station, measure } from '../../src/physics/body.ts'
const flags = process.argv.slice(2)
assert(flags.every((f) => ['--accept', '--record'].includes(f)) && flags.length <= 1)
const base = '.work/body',
  binary = base + '/audit',
  manifest = 'src/physics/body.json'
mkdirSync(base, { recursive: true })
execFileSync(process.env.CXX || 'c++', [
  '-std=c++20',
  '-O3',
  '-Iphysics',
  'physics/body/audit.cpp',
  '-o',
  binary,
])
const rows = ([9, 17] as const).map((step) => {
  const files = ['a', 'b'].map((s) => 'public/physics/body-' + step + '-' + s + '.bin')
  const [a, b] = files.map((file) => decode(Uint8Array.from(readFileSync(file)).buffer))
  const motion = bodyMotion(a, b)
  const hash = files.map((file) => createHash('sha256').update(readFileSync(file)).digest('hex'))
  const result = execFileSync(binary, files, { encoding: 'utf-8' })
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  const sweep = result[1]
  if (sweep.boundary !== motion.skin.length) throw Error('mesh mismatch')
  const probe = [0, 1].map((t) =>
    measure(motion.sample(t).p, motion.skin, ...(station[step] as [number, number])),
  )
  const travel = Math.max(...motion.travel)
  const error = Math.max(...a.x.slice(0, 176).map((p, i) => p.distanceTo(a.seed[i])))
  const layers = layerCheck(a, b, step)
  const expected = step === 9 ? [1, 1, 1, 1, -1, -1] : [1, 1, 2, 2, -2, -2, -1, -1]
  for (const row of layers) {
    assert.deepEqual(row.center, expected, 'unexpected layer groups at original station')
    assert(
      row.wrong === 0 &&
        row.matched > 0 &&
        row.matched <= row.complete &&
        row.complete <= row.covered,
    )
  }
  for (const cut of probe) assert.equal(cut.cuts.length, expected.length * 2)
  return { step, hash, sweep, probe, travel, error, bulk: volumeStrain(a, b), layers }
})
const data = JSON.stringify(rows, null, 2) + '\n'
console.log(data)
if (flags.includes('--record')) writeFileSync(manifest, data)
else {
  // Preserve exact indices, counts and hashes. Tolerate numerical noise
  // from the math library and fused multiply-add on other platforms.
  function compare(a: unknown, b: unknown) {
    if (typeof a === 'number' && typeof b === 'number' && !Number.isInteger(a)) {
      assert(Math.abs(a - b) < 1e-8, 'metric changed')
    } else if (a && b && typeof a === 'object' && typeof b === 'object') {
      assert.deepEqual(Object.keys(a), Object.keys(b))
      for (const key of Object.keys(a)) compare(Reflect.get(a, key), Reflect.get(b, key))
    } else assert.equal(a, b)
  }
  compare(JSON.parse(readFileSync(manifest, 'utf8')), rows)
}
if (flags.includes('--accept')) {
  // The reference poses have no measured material profile or contiguous
  // full-step trajectory. Numerical screening alone cannot replace either.
  const missing = ['未覆盖完整折叠路径', '未标定实际纸张']
  for (const { step, sweep: r, bulk } of rows) {
    const prefix = '第 ' + step + ' 步'
    if (r.gauge[1] > 0.071 * 1.02) missing.push(prefix + '厚度投影偏高')
    if (r.skin[1] > 1.02 || r.skin[0] < 0.98) missing.push(prefix + '纸面变形超过筛查线')
    if (bulk.min < 0.98 || bulk.max > 1.02) missing.push(prefix + '内部变形超过筛查线')
  }
  console.error('未放行。' + missing.join('，') + '。')
  process.exitCode = 1
}
