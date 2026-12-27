import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { availableParallelism, endianness } from 'node:os'
import assert from 'node:assert/strict'
import { decodePetal, retained, reliefResolution } from '../../src/physics/petal.ts'
import { green } from './strain.ts'
import { decodeKami, kamiGauge } from '../../src/physics/kami.ts'
import { extendKami, residual } from '../../src/physics/closure.ts'
import { foldAtMarks } from '../../src/physics/relieve.ts'
import base from '../../src/physics/relieve.json' with { type: 'json' }
import kami from '../../src/physics/kami.json' with { type: 'json' }
import prior from '../../src/physics/closure.json' with { type: 'json' }
import feed from '../../src/physics/infeed.json' with { type: 'json' }
import prevNest from '../../src/physics/nest.json' with { type: 'json' }
import prevSettle from '../../src/physics/settle.json' with { type: 'json' }
import prevSqueeze from '../../src/physics/squeeze.json' with { type: 'json' }
import prevReach from '../../src/physics/reach.json' with { type: 'json' }
import prevTurn from '../../src/physics/turn.json' with { type: 'json' }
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
const initial = decodeKami(
  decodePetal(
    retained(unpack('petal', base.hash), unpack('retained', base.tail)),
    unpack('gather', base.gather),
    unpack('relieve', kami.relief),
  ),
  unpack('kami', kami.hash),
)
const recover = process.argv.includes('--recover')
const nest = recover || process.argv.includes('--nest')
const settle = nest || process.argv.includes('--settle')
const squeeze = settle || process.argv.includes('--squeeze')
const reach = squeeze || process.argv.includes('--reach')
const turn = reach || process.argv.includes('--turn')
const more = turn || process.argv.includes('--infeed')
const name = recover
  ? 'recover'
  : nest
    ? 'nest'
    : settle
      ? 'settle'
      : squeeze
        ? 'squeeze'
        : reach
          ? 'reach'
          : turn
            ? 'turn'
            : more
              ? 'infeed'
              : 'closure'
const next = more ? extendKami(initial, unpack('closure', prior.hash)) : initial
const afterFeed = turn ? extendKami(next, unpack('infeed', feed.hash)) : next
const afterTurn = reach ? extendKami(afterFeed, unpack('turn', prevTurn.hash)) : afterFeed
const afterReach = squeeze ? extendKami(afterTurn, unpack('reach', prevReach.hash)) : afterTurn
const afterSqueeze = settle
  ? extendKami(afterReach, unpack('squeeze', prevSqueeze.hash))
  : afterReach
const afterSettle = nest
  ? extendKami(afterSqueeze, unpack('settle', prevSettle.hash))
  : afterSqueeze
const path = recover ? extendKami(afterSettle, unpack('nest', prevNest.hash)) : afterSettle
const digest = hash(read(name))
const full = extendKami(path, unpack(name, digest))
const n = full.count - path.count,
  knots = Array.from({ length: n + 1 }, (_, i) => path.count + i)
const count = n + path.count
const program = dir + name + '72'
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
// Include both boundary knots in each job. The checker emits one row
// per span, indexed from zero in its input stream.
const run = promisify(execFile)
async function batch(begin: number, stop: number) {
  const work = run(program, ['--whole'])
  work.child.stdin!.end(Buffer.concat(buf.slice(begin, stop + 1)))
  const { stdout } = await work
  const lines = stdout.trim().split('\n')
  assert.equal(lines.length, stop - begin)
  return lines.map((line, j) => {
    const r = line.trim().split(/\s+/).map(Number)
    assert.equal(r[0], j)
    r[0] += begin
    return r
  })
}
const jobs = Math.min(6, n, availableParallelism())
const boundary = (i: number) => Math.floor((i * n) / jobs)
const rows = (
  await Promise.all(Array.from({ length: jobs }, (_, i) => batch(boundary(i), boundary(i + 1))))
).flat()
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
  dir + name + '.grid',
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
  parent: recover
    ? prevNest.hash
    : nest
      ? prevSettle.hash
      : settle
        ? prevSqueeze.hash
        : squeeze
          ? prevReach.hash
          : reach
            ? prevTurn.hash
            : turn
              ? feed.hash
              : more
                ? prior.hash
                : kami.hash,
  hash: digest,
  gridHash,
  count,
  spans: n,
  pairs: rows.reduce((s, r) => s + r[8], 0),
  depth: Math.max(...rows.map((r) => r[2])),
  markers: [
    path.count,
    ...(settle
      ? []
      : squeeze
        ? [path.count + 25]
        : reach
          ? [path.count + 50]
          : turn
            ? [path.count + 51]
            : more
              ? [path.count + 36, path.count + 62]
              : []),
    count,
  ].map((k) => ({
    ...residual(full, k),
    angles: foldAtMarks(full.at(k / count)).map((v) => v.angle),
  })),
}
console.log(summary)
const file = 'src/physics/' + name + '.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(summary, null, 2) + '\n')
else assert.deepEqual(summary, JSON.parse(readFileSync(file, 'utf8')))
