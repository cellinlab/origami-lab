import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { endianness } from 'node:os'
import {
  correlate,
  decodeCorner,
  meshSize,
  join,
  heading,
  targets,
  coverage,
  tutorialHeading,
  witness,
  type Corner,
} from '../../src/physics/corner.ts'
import { decodePress } from '../../src/physics/square.ts'
import { bodyMotion } from '../../src/physics/body.ts'
import parent from '../../src/physics/guide.json' with { type: 'json' }

import { reach } from './reach.ts'
const root = '.work/corner/'
mkdirSync(root, { recursive: true })
const record = process.argv.includes('--record')
const read = (name: string) =>
  Uint8Array.from(readFileSync('public/physics/' + name + '.bin')).buffer
const hash = (b: ArrayBuffer) => createHash('sha256').update(new Uint8Array(b)).digest('hex')
assert.equal(endianness(), 'LE')
for (const name of ['check', 'pair']) {
  execFileSync('c++', [
    '-O3',
    '-std=c++20',
    '-ffp-contract=off',
    'physics/corner/' + name + '.cpp',
    '-o',
    root + name,
  ])
}
const source = read('guide')
assert.equal(hash(source), parent.hash)
const base = decodePress(read('square'), source).at(1)
const w = read('wing'),
  n = read('neck')
const wing = decodeCorner(w, 'wing'),
  neck = decodeCorner(n, 'neck')
const path = correlate(wing, neck)
const bytes = (v: Float64Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength)
const run = (program: string, files: Buffer[]) =>
  execFileSync(root + program, [], {
    input: Buffer.concat(files),
    encoding: 'utf8',
    maxBuffer: 1e7,
  })
    .trim()
    .split('\n')
    .map((line) => line.split(' ').map(Number))
function audit(piece: Corner) {
  const name = piece.piece
  const k0 = piece.at(0).grid(48)
  for (const [j, u] of k0.u.entries()) {
    const ref = base.frame(u)
    assert.ok(k0.x[j].distanceTo(ref.center) < 1e-10)
    assert.ok(k0.d[j].distanceTo(ref.normal.multiplyScalar(0.0355)) < 1e-10)
  }
  const stats = run(
    'check',
    Array.from(piece.times, (_, i) => bytes(piece.poles(i))),
  )
  assert.equal(stats.length, piece.count)
  for (const [k, row] of stats.entries()) {
    const [i, bad, , lo, hi, clear, margin, , pairs] = row
    assert.ok(
      i === k &&
        bad === 0 &&
        lo >= 0.98 &&
        hi <= 1.02 &&
        clear === 1 &&
        margin === 1 &&
        pairs >= 576,
      name + ' failed interval ' + k,
    )
  }
  console.log(name, 'verified', stats.length)
  const probe = targets(name)
  for (const k of name === 'neck' ? [16, 16.2, 16.4, 17] : [9]) {
    const i = piece.times.indexOf(k)
    assert.ok(i >= 0)
    const pose = piece.at(k === 17 || k === 9 ? 1 : i / piece.count)
    console.log(k, probe(pose, k), name === 'neck' ? heading(pose) : '')
  }
  const digest = createHash('sha256')
  const file = root + name + '.grid'
  const rest = piece.at(0).grid(meshSize)
  const mesh = bodyMotion(rest, rest)
  const tri = Uint32Array.from(mesh.skin.flat())
  function add(b: Buffer) {
    digest.update(b)
    appendFileSync(file, b)
  }
  writeFileSync(file, Buffer.alloc(0))
  add(Buffer.from(new Uint32Array([mesh.n * 2, mesh.skin.length, piece.count]).buffer))
  add(Buffer.from(tri.buffer))
  for (let i = 0; i <= piece.count; i++) {
    const { x, d } = piece.at(i / piece.count).grid(meshSize)
    const positions = new Float64Array(6 * x.length)
    for (let j = 0; j < x.length; j++) {
      x[j]
        .clone()
        .add(d[j])
        .toArray(positions, j * 3)
      x[j].sub(d[j]).toArray(positions, (j + x.length) * 3)
    }
    add(bytes(positions))
  }
  return {
    hash: hash(name === 'wing' ? w : n),
    count: stats.length,
    gridHash: digest.digest('hex'),
    pairs: stats.reduce((v, r) => v + r[8], 0),
    maxDepth: Math.max(...stats.map((r) => r[2])),
  }
}
const bound = reach(wing, neck)
console.log('reach', bound)
assert.ok(bound.ratio + 1e-9 < 1)
for (const t of [9, 16, 16.2, 17]) {
  const field = t === 9 ? wing : neck
  const rays = coverage(field, t)
  console.log('ray check', t, rays, t === 9 ? '' : tutorialHeading(t))
  assert.deepEqual(coverage(field, t, meshSize * 2), rays)
}
// Undo the relative displacement at a known overlap. No duration or
// topological exemption may allow this original pair to pass.
const collision = [wing, neck].map((v, i) =>
  bytes(v.poles(witness.k).map((x, j) => x + (i - 0.5) * witness.offset[j % 3])),
)
assert.equal(run('pair', [...collision, ...collision])[0][1], 0)
const report = {
  parent: parent.hash,
  meshSize,
  join,
  wing: audit(wing),
  neck: audit(neck),
  count: path.count,
}
const nets = path.times.flatMap((_, k) => {
  const v = path.sample(k)
  return [
    bytes(wing.poles(Math.round(v.wing * wing.count))),
    bytes(neck.poles(Math.round(v.neck * neck.count))),
  ]
})
const pairs = run('pair', nets)
assert.equal(pairs.length, path.count)
for (const [i, row] of pairs.entries()) assert.deepEqual(row, [i, 1, -1, -1])
const result = 'src/physics/corner.json'
if (record) writeFileSync(result, JSON.stringify(report, null, 2) + '\n')
else assert.deepEqual(report, JSON.parse(readFileSync(result, 'utf8')))
console.log(report)
