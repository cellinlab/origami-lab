import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { endianness } from 'node:os'
import assert from 'node:assert/strict'
import { decodePetal, retained, reliefResolution } from '../../src/physics/petal.ts'
import { green } from './strain.ts'
import { decodeKami, kamiGauge } from '../../src/physics/kami.ts'
import { extendKami, residual } from '../../src/physics/closure.ts'
import { foldAtMarks } from '../../src/physics/relieve.ts'
import base from '../../src/physics/relieve.json' with { type: 'json' }
import kami from '../../src/physics/kami.json' with { type: 'json' }
import { dump } from './grid.ts'
const dir = '.work/petal/'
mkdirSync(dir, { recursive: true })
assert.equal(endianness(), 'LE')
const hash = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
const read = (name: string) => readFileSync('public/physics/' + name + '.bin')
function unpack(name: string, digest: string) {
  const data = read(name)
  assert.equal(hash(data), digest)
  return Uint8Array.from(gunzipSync(data)).buffer
}
const path = decodeKami(
  decodePetal(
    retained(unpack('petal', base.hash), unpack('retained', base.tail)),
    unpack('gather', base.gather),
    unpack('relieve', kami.relief),
  ),
  unpack('kami', kami.hash),
)
const digest = hash(read('closure'))
const full = extendKami(path, unpack('closure', digest))
const n = full.count - path.count,
  knots = Array.from({ length: n + 1 }, (_, i) => path.count + i)
const count = n + path.count
const program = dir + 'closure72'
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-DJIN_KAMI',
  '-ffp-contract=off',
  'physics/corner/check.cpp',
  '-o',
  program,
])
const buf = knots.map((k) => Buffer.from(full.poles(k).buffer))
const rows = execFileSync(program, ['--whole'], { input: Buffer.concat(buf) })
  .toString()
  .trim()
  .split('\n')
  .map((s) => s.trim().split(/\s+/).map(Number))
assert.equal(rows.length, n)
for (const [i, r] of rows.entries()) {
  assert.ok(
    r.length === 10 &&
      r.every(Number.isFinite) &&
      r[0] === i &&
      r[1] === 0 &&
      r[3] >= 0.98 &&
      r[4] <= 1.02 &&
      r[5] === 1 &&
      r[6] === 1 &&
      r[8] >= 112 ** 2 &&
      r[9] === 0,
    JSON.stringify(r),
  )
}
const gridHash = dump(
  { count: n, at: (q) => full.at((path.count + q * n) / count) },
  dir + 'closure.grid',
  reliefResolution,
)
const strains = knots.map((k) => {
  const coarse = green(full.poles(k), 3, 112, 150, kamiGauge)
  const fine = green(full.poles(k), 5, 112, 150, kamiGauge)
  for (const key of ['membrane', 'volume'] as const)
    assert.ok(Math.abs(coarse[key] - fine[key]) < 1e-5)
  return fine
})
console.log('RMS at knots', strains[0], strains.at(-1), Math.max(...strains.map((v) => v.volume)))
const summary = {
  parent: kami.hash,
  hash: digest,
  gridHash,
  count,
  spans: n,
  pairs: rows.reduce((s, r) => s + r[8], 0),
  depth: Math.max(...rows.map((r) => r[2])),
  markers: [path.count, count].map((k) => ({
    ...residual(full, k),
    angles: foldAtMarks(full.at(k / count)).map((v) => v.angle),
  })),
}
console.log(summary)
const file = 'src/physics/closure.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(summary, null, 2) + '\n')
else assert.deepEqual(summary, JSON.parse(readFileSync(file, 'utf8')))
