import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { decodePetal, retained, reliefResolution } from '../../src/physics/petal.ts'
import { decodeKami, comparePaper, locationInSpan } from '../../src/physics/kami.ts'
import relief from '../../src/physics/relieve.json' with { type: 'json' }
import { dump } from './grid.ts'

const folder = '.work/petal/',
  program = folder + 'check72'
mkdirSync(folder, { recursive: true })
assert.equal(endianness(), 'LE')
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-DJIN_KAMI',
  '-ffp-contract=off',
  'physics/corner/check.cpp',
  '-o',
  program,
])
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const read = (name: string) => readFileSync('public/physics/' + name + '.bin')
function unpack(name: string, digest: string) {
  const file = read(name)
  assert.equal(hash(file), digest)
  return Uint8Array.from(gunzipSync(file)).buffer
}
const parent = decodePetal(
  retained(unpack('petal', relief.hash), unpack('retained', relief.tail)),
  unpack('gather', relief.gather),
  unpack('relieve', relief.relief),
)
type Track = Pick<typeof parent, 'count' | 'poles'>
function poles(path: Track, i: number) {
  return Buffer.from(path.poles(i).buffer)
}
async function run(path: Track) {
  const step = Math.ceil(path.count / 8)
  return (
    await Promise.all(
      Array.from(
        { length: 8 },
        (_, j) =>
          new Promise<number[][]>((resolve, reject) => {
            const start = j * step,
              n = Math.min(step, path.count - start)
            const child = execFile(program, ['--whole'], (err, s) => {
              if (err) return reject(err)
              const rows = s
                .trim()
                .split('\n')
                .map((line) => line.split(' ').map(Number))
              if (
                rows.length !== n ||
                rows.some((r, i) => r.length !== 10 || !r.every(Number.isFinite) || r[0] !== i)
              )
                return reject(Error('missing solid rows'))
              resolve(rows)
            })
            child.stdin!.on('error', reject)
            child.stdin!.end(
              Buffer.concat(Array.from({ length: n + 1 }, (_, i) => poles(path, start + i))),
            )
          }),
      ),
    )
  ).flat()
}
function rejected(rows: number[][]) {
  return rows.flatMap(([, bad, , lo, hi, clear, room, , pairs], i) =>
    bad || lo < 0.98 || hi > 1.02 || clear !== 1 || room !== 1 || pairs < 112 ** 2 ? [i] : [],
  )
}
const rows = await run(parent)
const spans = rejected(rows),
  witnesses = rows.flatMap((r, i) => (r[9] ? [i] : []))
assert.ok(rows.every((r) => r[5] === 1 && r[6] === 1))
assert.ok(spans.includes(221) && witnesses.includes(221))
console.log('uncertified', spans, 'including point violations', witnesses)
if (process.argv.includes('--seed')) {
  writeFileSync(
    folder + 'kami.seed',
    Buffer.concat(Array.from({ length: parent.count + 1 }, (_, i) => poles(parent, i))),
  )
  writeFileSync(
    folder + 'kami.ids',
    spans.filter((i) => i < parent.tip || i >= parent.open).join('\n'),
  )
} else {
  const digest = hash(read('kami'))
  const path = decodeKami(parent, unpack('kami', digest))
  assert.deepEqual(path.edits, spans)
  for (const [i, k] of path.index.entries()) assert.deepEqual(path.poles(k), parent.poles(i))
  for (let i = 0; i <= path.open / 2; i++)
    assert.deepEqual(path.poles(i), path.poles(path.open - i))
  const values = comparePaper(path, parent, 221 + locationInSpan)
  assert.ok(values[0] < 0.02 && values[1] > 0.02 && values[2] < 0.02)
  const checked = await run(path)
  assert.deepEqual(rejected(checked), [])
  assert.ok(checked.every((r) => r[9] === 0))
  const gridHash = dump(path, folder + 'kami.grid', reliefResolution)
  const report = {
    relief: relief.relief,
    hash: digest,
    gridHash,
    count: path.count,
    resolution: reliefResolution,
    fork: path.fork,
    spans,
    witnesses,
    maxShift: path.maxShift,
    compression: values,
    pairs: checked.reduce((s, r) => s + r[8], 0),
    depth: Math.max(...checked.map((r) => r[2])),
  }
  const file = 'src/physics/kami.json'
  if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
  else {
    const expected = JSON.parse(readFileSync(file, 'utf8'))
    for (const [i, v] of values.entries()) assert.ok(Math.abs(v - expected.compression[i]) < 1e-8)
    assert.deepEqual({ ...report, compression: expected.compression }, expected)
  }
  console.log(report)
}
