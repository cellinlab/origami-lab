import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import { decodeSquare, expandSquare, skinPair } from '../../src/physics/square.ts'
import { timeOf, squareStart } from '../../src/physics/squareStart.ts'
import { bodyMotion } from '../../src/physics/body.ts'
import { makeTrack } from '../../src/physics/path.ts'
import { gauge, screen } from '../../src/physics/prefold.ts'
import { hash, save } from '../round/files.ts'
import { volumeStrain } from '../body/bulk.ts'

const root = '.work/square'
mkdirSync(root, { recursive: true })
assert.equal(endianness(), 'LE')
const record = process.argv.includes('--record')
const candidate = process.argv.includes('--candidate')
const packed = candidate ? root + '/candidate.bin' : 'public/physics/square.bin'
const bytes = readFileSync(packed)
const source = root + '/expanded.bin'
const full = Buffer.from(expandSquare(Uint8Array.from(bytes).buffer))
writeFileSync(source, full)
const field = decodeSquare(Uint8Array.from(bytes).buffer)
const { count, cells, inc, end } = field
const cmd = root + '/check'
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-ffp-contract=off',
  'physics/square/check.cpp',
  '-o',
  cmd,
])
// For the lower bound, cover every pair >= 5 mm apart in the original
// sheet. For the upper bound a single witness suffices (spacing.py).
const cutoff = 5,
  minimum = 0.07255
const check = execFileSync(cmd, [source, String(minimum), String(cutoff)], { encoding: 'utf8' })
const spans = check
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s))
assert.equal(count, spans.length)
for (const [i, r] of spans.entries()) {
  assert.equal(i, r.i)
  assert.ok(r.cells >= cells * cells && r.unresolved === 0)
  assert.ok(r.lower > 1 - screen && r.upper < 1 + screen)
  assert.equal(r.clear, 1)
  assert.equal(r.room, 1)
  assert.ok(r.radius > 0 && r.pairs >= cells * cells && r.near + r.far >= r.pairs)
}
// Negative control. Both ends stay unchanged. One interior temporal
// coefficient moves a single control in the middle of the paper.
const bad = Buffer.from(full)
const stride = (cells + 3) ** 2
bad.writeInt32LE(3 * 2 ** 22, 20 + 12 * (Math.floor(count / 2) * stride + Math.floor(stride / 2)))
writeFileSync(root + '/counterexample.bin', bad)
const fail = spawnSync(cmd, [root + '/counterexample.bin'], { encoding: 'utf8' })
assert.equal(fail.status, 1)
assert.ok(
  fail.stdout
    .trim()
    .split('\n')
    .some((s) => JSON.parse(s).unresolved > 0),
)

// Additional check of the chordal approximation used to draw the curved
// sheet. The full-solid bounds above are for the continuous spline only.
const n = 96
const start = field.at(5).grid(n)
const geometry = bodyMotion(start, start)
const frames = Array.from({ length: count + 1 }, (_, i) => {
  const state = field.at(timeOf(inc * i))
  const ref = squareStart(timeOf(inc * i), 0)
  const sheet = state.grid(n)
  const r = spans[Math.min(i, count - 1)]
  let error = 0
  for (const [j, u] of sheet.u.entries()) {
    const v = sheet.x[j]
    assert.ok(Math.abs(sheet.d[j].length() - gauge / 2) < 1e-10)
    if (i)
      assert.ok(
        2 * Math.abs(v.clone().applyAxisAngle(new Vector3(1, 0, 0), state.a).y) + gauge <=
          spans[i - 1].extent + 1e-9,
      )
    const e = v.distanceTo(ref.map(u))
    error = Math.max(error, e)
    if (j === 0 || j === n || j === sheet.count - 1 || j === sheet.count - 1 - n)
      assert.ok(e <= r.corner)
    if (j === (sheet.count - 1) / 2) assert.ok(e <= r.center)
  }
  assert.ok(error <= r.drift)
  return Float64Array.from([...sheet.x, ...sheet.d].flatMap((v) => v.toArray()))
})
const path = makeTrack(start, frames, 0)
const files = save(path, 6, root)
const digest = createHash('sha256')
for (const file of files) digest.update(readFileSync(file))
const refine = root + '/refine'
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-ffp-contract=off',
  '-pthread',
  'physics/square/refinement.cpp',
  '-o',
  refine,
])
// Compare layer pruning and band boundaries against a complete enumeration.
for (const size of ['192x8', '1536x16']) {
  const [fast, full] = execFileSync(refine, [source, size, size + '!'], { encoding: 'utf8' })
    .trim()
    .split('\n')
  assert.deepEqual(JSON.parse(fast), JSON.parse(full))
}
const sizes = [
  '48',
  '96',
  '192',
  '384',
  '768',
  '1536',
  '3072',
  '6144',
  '1536x4',
  '3072x4',
  '6144x4',
  '6144x8',
  '8192x8',
  '12288x12',
  '16384x16',
  '24576x24',
]
const tag = ({ n, layers }: { n: number; layers: number }) =>
  layers === 1 ? String(n) : n + 'x' + layers
const polys: { n: number; layers: number; min: number; max: number }[] = execFileSync(
  refine,
  [source, ...sizes.map(String)],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n')
  .map((row) => JSON.parse(row))
assert.deepEqual(polys.map(tag), sizes)
for (const row of polys.slice(0, 4)) {
  const { n } = row
  const s = field.at(end).grid(n)
  const { min, max } = volumeStrain(s, s)
  assert.ok(Math.abs(min - row.min) < 1e-9 && Math.abs(max - row.max) < 1e-9)
}
assert.ok(polys.at(-1)!.min > 1 - screen && polys.at(-1)!.max < 1 + screen)
const terminal = field.at(end)
const tip = new Vector3(150 / Math.SQRT2, 0, 0)
const reach = terminal.map(tip).x * 2
const uv = [
  [130.936830918679, 64.150193423434],
  [133.807472594918, 88.374560243579],
]
const { sides, rest, separation } = skinPair(terminal, uv)
assert.ok(rest >= cutoff && sides.every((s) => Math.abs(s) === 1))
assert.ok(separation >= minimum && separation < minimum + 0.00001)
const spacing = { minimum, cutoff, uv, sides, rest, separation, at: end }
const vertical = terminal
  .map(new Vector3(0, tip.x, 0))
  .distanceTo(terminal.map(new Vector3(0, -tip.x, 0)))
const data = {
  spacing,
  vertical,
  hash: hash(bytes),
  expandedHash: hash(full),
  gauge,
  screen,
  count,
  cells,
  inc,
  end,
  reach,
  spans,
  polys,
  mesh: { n, triangles: geometry.skin.length, hash: digest.digest('hex') },
}
const serialized =
  JSON.stringify(data, null, 2).replace(
    /    \{\n[^{}]*?\n    \}/g,
    (block) => '    ' + JSON.stringify(JSON.parse(block)),
  ) + '\n'
writeFileSync(root + '/result.json', serialized)
console.log({ end, count, reach, polys, mesh: data.mesh, last: spans.at(-1) })
const report = 'src/physics/square.json'
if (record) {
  assert.ok(!candidate)
  writeFileSync(report, serialized)
} else if (!candidate) {
  const saved = JSON.parse(readFileSync(report, 'utf8'))
  for (const key of ['hash', 'expandedHash', 'gauge', 'screen', 'count', 'cells', 'inc'] as const)
    assert.equal(data[key], saved[key])
  assert.ok(Math.abs(saved.end - end) < 1e-12 && Math.abs(saved.reach - reach) < 1e-9)
  assert.deepEqual(saved.spacing.uv, uv)
  assert.deepEqual(saved.spacing.sides, sides)
  for (const key of ['minimum', 'cutoff', 'separation', 'rest', 'at'] as const)
    assert.ok(Math.abs(saved.spacing[key] - spacing[key]) < 1e-9)
  assert.ok(Math.abs(saved.vertical - vertical) < 1e-9)
  assert.equal(saved.mesh.n, n)
  assert.equal(saved.mesh.triangles, geometry.skin.length)
  assert.deepEqual(saved.polys.map(tag), sizes)
  assert.equal(saved.spans.length, count)
  for (const [i, r] of data.spans.entries())
    for (const k of Object.keys(r)) assert.ok(Math.abs(r[k] - saved.spans[i][k]) < 1e-8)
  for (const { n, layers, min, max } of polys) {
    const ref = saved.polys.find(
      (row: { n: number; layers: number }) => row.n === n && row.layers === layers,
    )
    assert.ok(Math.abs(min - ref.min) < 1e-8 && Math.abs(max - ref.max) < 1e-8)
  }
}
