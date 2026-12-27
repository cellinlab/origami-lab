import { locateLayers, type Probe } from '../../src/physics/press.ts'
import { pliesAt } from '../stack.ts'
import { cornerBounds, tracePress } from './turn.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { decodePress, decodeSquare, expandSquare, skinPair } from '../../src/physics/square.ts'
import { squareStart } from '../../src/physics/squareStart.ts'
import { bodyMotion } from '../../src/physics/body.ts'
import { gauge, screen } from '../../src/physics/prefold.ts'
import { makeTrack } from '../../src/physics/path.ts'
import { hash, save } from '../round/files.ts'
import before from '../../src/physics/square.json' with { type: 'json' }

const guided = process.argv.includes('--guide')
const name = guided ? 'guide' : 'press'
const root = '.work/' + name
mkdirSync(root, { recursive: true })
assert.equal(endianness(), 'LE')
const record = process.argv.includes('--record')
const candidate = process.argv.includes('--candidate')
assert.ok(!(record && candidate))
const pred = readFileSync('public/physics/square.bin')
assert.equal(hash(pred), before.hash)
const bytes = readFileSync(candidate ? root + '/candidate.bin' : 'public/physics/' + name + '.bin')
const original = Uint8Array.from(pred).buffer,
  packed = Uint8Array.from(bytes).buffer
const old = decodeSquare(original)
const field = decodePress(original, packed)
const full = Buffer.from(expandSquare(packed, true))
const source = root + '/expanded.bin'
writeFileSync(source, full)
const { count, cells, inc: angle } = field
const cmd = root + '/check'
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-ffp-contract=off',
  'physics/square/check.cpp',
  '-o',
  cmd,
])
const minimum = guided ? 0.07255 : 0.05495,
  cutoff = 5
const spans = execFileSync(cmd, [source, String(minimum), String(cutoff)], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s))
assert.equal(spans.length, count)
for (const [i, r] of spans.entries()) {
  assert.equal(r.i, i)
  assert.ok(r.clear === 1 && r.room === 1 && r.unresolved === 0)
  assert.ok(r.cells >= cells * cells && r.pairs >= cells * cells && r.radius > 0)
  assert.ok(r.lower > 1 - screen && r.upper < 1 + screen)
  assert.ok(r.envelope >= r.extent)
  assert.ok(Number.isFinite(r.heightRate))
  if (guided && i >= 64) assert.ok(r.heightRate < -0.018)
}
// Only use the stack order if all the preceding solid checks passed.
const windows: Probe[] = JSON.parse(
  execFileSync(cmd, [source, guided ? '--guide' : '--layers'], { encoding: 'utf8' }),
)
assert.deepEqual(
  windows.map((w) => [w.x, w.radius, w.begin, w.end, w.layers.map((l) => l.sign)]),
  [
    [5, 0.1, 0, guided ? 2 : count, [1, -1]],
    [15, 0.5, 0, count, [1, -1, 1, -1]],
    ...(guided ? [[5, 0.1, 10, count, [1, -1, 1, -1]]] : []),
  ],
)
for (const probe of windows) {
  assert.equal(pliesAt(6, probe.x, 0).length, 4)
  for (const [j, p] of locateLayers(field.at(probe.begin / count), cells, probe).entries()) {
    const {
      startZ: [lo, hi],
      minDet,
    } = probe.layers[j]
    assert.ok(minDet > 0 && p.z >= lo && p.z <= hi)
  }
}
// Opposing skins at a known time. Their separation bounds the
// minimum from above. The lower bound above uses no witness input.
const uv = guided
  ? before.spacing.uv
  : [
      [129.7580693136926, 63.55272818422866],
      [132.8227225736128, 87.65885704093185],
    ]
const at = guided ? 0 : 23.94516359302944 / count
const { rest, sides, separation } = skinPair(field.at(at), uv)
assert.ok(rest >= cutoff && sides.every((s) => Math.abs(s) === 1))
assert.ok(separation >= minimum && separation < minimum + 0.00001)
const spacing = { at, uv, rest, sides, minimum, cutoff, separation }
const n = 160
const start = field.at(0).grid(n)
const last = old.at(old.end).grid(n)
const guide = squareStart(old.end, 0)
const geometry = bodyMotion(start, start)
const samples: { reach: number; vertical: number; height: number }[] = []
const frames = Array.from({ length: count + 1 }, (_, k) => {
  const sheet = k ? field.at(k / count).grid(n) : start
  const r = spans[Math.max(0, k - 1)]
  // A pair of actual outer skin points bounds the extent from below.
  const project = (v: { y: number; z: number }) => v.y * Math.cos(angle) - v.z * Math.sin(angle)
  let low = Infinity,
    high = -Infinity
  for (const [i, v] of sheet.x.entries()) {
    const d = sheet.d[i]
    if (!k) {
      assert.ok(v.distanceTo(last.x[i]) < 1e-10)
      assert.ok(d.distanceTo(last.d[i]) < 1e-10)
    }
    assert.ok(Math.abs(d.length() - gauge / 2) < 1e-10)
    const y = project(v),
      w = Math.abs(project(d))
    low = Math.min(low, y - w)
    high = Math.max(high, y + w)
    const e = v.distanceTo(guide.map(sheet.u[i]))
    assert.ok(e <= r.drift)
    if (i === 0 || i === n || i === sheet.count - 1 || i === sheet.count - 1 - n)
      assert.ok(e <= r.corner)
    if (i === (sheet.count - 1) / 2) assert.ok(e <= r.center)
  }
  const height = high - low
  assert.ok(height <= (k ? r.extent : before.spans.at(-1)!.extent))
  if (k < count) assert.ok(height <= spans[k].envelope)
  samples.push({
    reach: sheet.x[n].distanceTo(sheet.x[sheet.count - 1 - n]),
    vertical: sheet.x[0].distanceTo(sheet.x[sheet.count - 1]),
    height,
  })
  return Float64Array.from([...sheet.x, ...sheet.d].flatMap((v) => v.toArray()))
})
const files = save(makeTrack(start, frames, 0), 6, root)
const digest = createHash('sha256')
for (const file of files) digest.update(readFileSync(file))
// The old display mesh is a negative control. Do not infer a
// collision of the mathematical solid from its piecewise-linear chords.
if (!guided) {
  const coarse = field.at(13 / count).grid(96)
  save(
    makeTrack(
      coarse,
      [Float64Array.from([...coarse.x, ...coarse.d].flatMap((v) => v.toArray()))],
      0,
    ),
    6,
    root + '/coarse',
  )
}
const mesh = { clearance: 2e-5, n, triangles: geometry.skin.length, hash: digest.digest('hex') }
const data = {
  ...(guided ? { corners: cornerBounds(field) } : {}),
  windows,
  trace: tracePress(field),
  hash: hash(bytes),
  predecessor: hash(pred),
  expandedHash: hash(full),
  gauge,
  screen,
  cells,
  count,
  angle,
  spacing,
  mesh,
  samples,
  spans,
}
const text =
  JSON.stringify(data, null, 2).replace(
    /    \{\n[^{}]*?\n    \}/g,
    (block) => '    ' + JSON.stringify(JSON.parse(block)),
  ) + '\n'
console.log({ count, mesh, spacing, start: samples[0], end: samples.at(-1), last: spans.at(-1) })
writeFileSync(root + '/result.json', text)
const report = 'src/physics/' + name + '.json'
if (record) writeFileSync(report, text)
else if (!candidate) {
  const saved = JSON.parse(readFileSync(report, 'utf8'))
  if (data.corners) {
    assert.equal(saved.corners.length, count)
    for (const [i, bound] of data.corners.entries())
      assert.ok(Math.abs(saved.corners[i] - bound) < 1e-8)
  }
  assert.equal(saved.windows.length, windows.length)
  for (const [i, w] of windows.entries()) {
    const ref = saved.windows[i]
    assert.equal(w.x, ref.x)
    assert.equal(w.begin, ref.begin)
    assert.equal(w.end, ref.end)
    assert.equal(w.radius, ref.radius)
    assert.equal(w.layers.length, ref.layers.length)
    for (const [j, r] of w.layers.entries()) {
      const other = ref.layers[j]
      assert.deepEqual(r.box, other.box)
      assert.equal(r.sign, other.sign)
      assert.ok(Math.abs(r.minDet - other.minDet) < 1e-8)
      for (const [k, z] of r.startZ.entries()) assert.ok(Math.abs(z - other.startZ[k]) < 1e-8)
    }
  }
  for (const [i, r] of data.trace.entries()) {
    assert.equal(saved.trace[i].step, r.step)
    assert.ok(Math.abs(saved.trace[i].bound - r.bound) < 1e-8)
  }
  for (const k of [
    'hash',
    'predecessor',
    'expandedHash',
    'gauge',
    'screen',
    'cells',
    'count',
    'angle',
  ] as const)
    assert.equal(data[k], saved[k])
  assert.equal(mesh.n, saved.mesh.n)
  assert.equal(mesh.clearance, saved.mesh.clearance)
  assert.equal(mesh.triangles, saved.mesh.triangles)
  assert.deepEqual(spacing.uv, saved.spacing.uv)
  assert.deepEqual(spacing.sides, saved.spacing.sides)
  for (const key of ['at', 'rest', 'minimum', 'cutoff', 'separation'] as const)
    assert.ok(Math.abs(saved.spacing[key] - spacing[key]) < 1e-10)
  for (const name of ['samples', 'spans'] as const) {
    assert.equal(saved[name].length, data[name].length)
    for (const [i, row] of data[name].entries())
      for (const k of Object.keys(row)) assert.ok(Math.abs(saved[name][i][k] - row[k]) < 1e-8)
  }
}
