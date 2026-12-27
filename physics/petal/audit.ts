import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import {
  decodePetal,
  retained,
  resolution as baseResolution,
  reliefResolution,
  readings,
  residuals,
  compromise,
  compression,
  witnessKnot,
  gatherKnot,
} from '../../src/physics/petal.ts'
import { expandSquare, decodeSquare } from '../../src/physics/square.ts'
import { dump } from './grid.ts'
import { compare } from './strain.ts'
import { contactReading, correction, correctionKnot } from '../../src/physics/relieve.ts'

const folder = '.work/petal/'
mkdirSync(folder, { recursive: true })
const bytes = (name: string) =>
  Uint8Array.from(readFileSync('public/physics/' + name + '.bin')).buffer
const source = bytes('square'),
  binary = bytes('petal')
const hash = (v: ArrayBuffer) => createHash('sha256').update(new Uint8Array(v)).digest('hex')
const packed = (v: ArrayBuffer) => Uint8Array.from(gunzipSync(new Uint8Array(v))).buffer
const relief = process.argv.includes('--relieve') ? bytes('relieve') : null
const resolution = relief ? reliefResolution : baseResolution
const gather = relief || process.argv.includes('--gather') ? bytes('gather') : null
const branch = !!gather || process.argv.includes('--retained')
const tail = branch ? bytes('retained') : null
const path = decodePetal(
  tail ? retained(packed(binary), packed(tail)) : packed(binary),
  gather ? packed(gather) : undefined,
  relief ? packed(relief) : undefined,
)
assert.equal(endianness(), 'LE')
const square = decodeSquare(source)
const last = square.at(square.end)
const first = path.at(0)
const initial = last.grid(resolution),
  next = first.grid(resolution)
for (const [i, p] of next.x.entries()) {
  assert.ok(p.distanceTo(initial.x[i]) < 1e-10 && next.d[i].distanceTo(initial.d[i]) < 1e-10)
}
assert.deepEqual(initial.faces, next.faces)
// Compare all spline coefficients across the seam, including ghost rows.
const expansion = new DataView(expandSquare(source))
const poles = path.poles(0),
  angle = square.count * square.inc
for (let i = 0; i < poles.length; i += 3) {
  const off = 20 + 4 * ((square.count - 1) * poles.length + i)
  const get = (k: number) => expansion.getInt32(off + 4 * k, true) / 2 ** 22
  const a = Math.floor(i / 345) - 1,
    b = ((i / 3) % 115) - 1
  const x = ((a - b) * 150) / 112 / Math.SQRT2 + get(0)
  const y = ((a + b - 112) * 150) / 112 / Math.SQRT2 + get(1)
  const z = get(2)
  assert.ok(
    Math.hypot(
      x - poles[i],
      y * Math.cos(angle) + z * Math.sin(angle) - poles[i + 1],
      z * Math.cos(angle) - y * Math.sin(angle) - poles[i + 2],
    ) < 1e-10,
  )
}
const program = folder + 'check'
execFileSync('c++', [
  '-O3',
  '-std=c++20',
  '-ffp-contract=off',
  'physics/corner/check.cpp',
  '-o',
  program,
])
const toBuffer = (i: number) => Buffer.from(path.poles(i).buffer)
function run(ids: number[]) {
  return new Promise<number[][]>((resolve, reject) => {
    const child = execFile(program, ['--whole'], (e, s) => {
      if (e) return reject(e)
      const rows = s
        .trim()
        .split('\n')
        .map((line) => line.split(' ').map(Number))
      resolve(rows)
    })
    child.stdin!.on('error', reject)
    child.stdin!.end(Buffer.concat(ids.map(toBuffer)))
  })
}
const failed = (await run([witnessKnot - 1, witnessKnot + 1]))[0]
const point = compression(path)
assert.ok(failed[1] > 0 && point.omitted < 0.98 && point.actual > 0.98)
console.log('Restoring the correction', point)
if (relief) {
  assert.ok(path.rejected && path.fork === 400)
  const rejected = contactReading(path.rejected)
  assert.ok(rejected.rest > 39 && rejected.mid < 0.066 && rejected.residual < 1e-9)
  const fixed = contactReading(path.at((path.fork + 1) / path.count))
  assert.ok(fixed.gap > 0.045)
  const [missing] = await run([correctionKnot - 1, correctionKnot + 1])
  const result = correction(path)
  assert.ok(
    missing[1] > 0 &&
      result.omitted < 0.98 &&
      Math.min(result.before, result.after, result.actual) > 0.98,
  )
  console.log('Restoring the relief correction', result)
} else if (gather) {
  const [skipped] = await run([gatherKnot - 1, gatherKnot + 1])
  const values = compression(path, 1e-4, gatherKnot)
  assert.ok(
    skipped[1] > 0 &&
      values.omitted < 0.98 &&
      Math.min(values.before, values.after, values.actual) > 0.98,
  )
  console.log('Restoring the gather correction', values)
}
const work = async () => {
  const size = Math.ceil(path.count / 6)
  const results = await Promise.all(
    Array.from({ length: Math.ceil(path.count / size) }, async (_, j) => {
      const begin = j * size,
        n = Math.min(size, path.count - begin)
      const stats = await run(Array.from({ length: n + 1 }, (_, r) => begin + r))
      assert.equal(stats.length, n)
      for (const [k, [id, bad, , lo, hi, clear, space, , pairs]] of stats.entries()) {
        assert.ok(
          id === k &&
            bad === 0 &&
            lo >= 0.98 &&
            hi <= 1.02 &&
            clear === 1 &&
            space === 1 &&
            pairs >= 112 * 112,
          'failed span ' + (begin + k),
        )
      }
      return stats
    }),
  )
  return results.flat()
}
const pending = work()
if (relief) {
  // Regression fixture. The smooth sheet is clear but an inscribed
  // 160-division mesh cuts across the opposite layer at knot 402.
  dump({ ...path, count: 1, at: (t) => path.at((401 + t) / path.count) }, folder + 'coarse.grid')
}
const gridHash = dump(
  path,
  folder +
    (relief ? 'relieve.grid' : gather ? 'gather.grid' : branch ? 'retained.grid' : 'path.grid'),
  resolution,
)
console.log('viewer grid', gridHash)
const stats = await pending
const trace = Array.from({ length: path.count + 1 }, (_, i) => readings(path, i))
const top = trace.reduce((j, r, i) => (r.dz > trace[j].dz ? i : j), 0)
function inspectRelief() {
  assert.ok(path.fork && gather && tail && relief && path.rejected)
  const old = decodePetal(retained(packed(binary), packed(tail)), packed(gather))
  for (let k = 0; k <= path.fork; k++) assert.deepEqual(old.poles(k), path.poles(k))
  const previous = compromise(old)
  const strain = compare(path, old, previous.frame)
  const before = contactReading(path.rejected)
  const after = contactReading(path.at((path.fork + 1) / path.count))
  return {
    relief: hash(relief),
    fork: path.fork,
    previous,
    strain,
    rejected: before.mid,
    after: after.mid,
  }
}
const report = {
  hash: hash(binary),
  ...(tail ? { tail: hash(tail) } : {}),
  ...(gather
    ? {
        gather: hash(gather),
        held: path.held,
        best: compromise(path),
        residual: [path.held, path.count].map((k) => residuals(path, k)),
      }
    : {}),
  ...(relief ? inspectRelief() : {}),
  parent: hash(source),
  count: path.count,
  resolution,
  gridHash,
  flap: path.flap,
  tip: path.tip,
  open: path.open,
  top,
  peak: trace[top].dz,
  maxDrift: Math.max(...trace.slice(path.open).map((r) => r.other)),
  end: trace.at(-1),
  target: path.times.at(-1),
  pairs: stats.reduce((s, r) => s + r[8], 0),
  depth: Math.max(...stats.map((r) => r[2])),
}
console.log(report)
const file = relief
  ? 'src/physics/relieve.json'
  : gather
    ? 'src/physics/gather.json'
    : branch
      ? 'src/physics/retained.json'
      : 'src/physics/petal.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
else assert.deepEqual(report, JSON.parse(readFileSync(file, 'utf8')))
