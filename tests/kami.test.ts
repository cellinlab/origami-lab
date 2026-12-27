import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { decodePetal, retained } from '../src/physics/petal.ts'
import {
  comparePaper,
  decodeKami,
  compressionAt,
  locationInSpan,
  paperMark,
  kamiGauge,
} from '../src/physics/kami.ts'
import { broadSweep, edgeLimit, returnReading } from '../src/physics/loose.ts'
import { looseMesh } from '../src/physics/looseMesh.ts'
import { spineMesh } from '../src/physics/spineMesh.ts'
import { oldTurn, returnOnset, spinePlane, spineStation } from '../src/physics/spineProbe.ts'
import { sequenceMesh } from '../src/physics/sequenceMesh.ts'
import { materialCoordinates, section } from '../src/physics/tuckProbe.ts'
import report from '../src/physics/kami.json' with { type: 'json' }
import base from '../src/physics/relieve.json' with { type: 'json' }

function read(name: string, hash: string) {
  const data = readFileSync('public/physics/' + name + '.bin')
  assert.equal(createHash('sha256').update(data).digest('hex'), hash)
  return Uint8Array.from(gunzipSync(data)).buffer
}
const parent = decodePetal(
  retained(read('petal', base.hash), read('retained', base.tail)),
  read('gather', base.gather),
  read('relieve', report.relief),
)
const bytes = read('kami', report.hash),
  path = decodeKami(parent, bytes)
test('retain all parent poses, including the exact reverse and all new time labels', () => {
  assert.equal(base.relief, report.relief)
  assert.equal(path.count, 510)
  assert.equal(path.fork, 422)
  assert.equal(path.maxShift, report.maxShift)
  assert.deepEqual(path.edits, report.spans)
  for (const [i, k] of path.labels.entries()) {
    assert.equal(i, path.tick(k))
    if (Number.isInteger(k)) assert.deepEqual(path.poles(i), parent.poles(k))
    if (i <= path.open / 2) assert.deepEqual(path.poles(i), path.poles(path.open - i))
  }
})
test('reject a missing midpoint, reordered labels, and damage to the symmetry axis', () => {
  assert.throws(() => decodeKami(parent, bytes.slice(0, -4)), /dimensions/)
  const copy = bytes.slice(0),
    v = new Int32Array(copy)
  v[5]++
  assert.throws(() => decodeKami(parent, copy), /asymmetric/)
  v[5]--
  v[4] = 99
  assert.throws(() => decodeKami(parent, copy), /span/)
  assert.throws(() => path.tick(NaN))
  assert.throws(() => path.at(1.0001))
})
test('the skin separation, depth guard and display offsets all use 72 µm', () => {
  const state = path.at(path.tick(221.5) / path.count)
  assert.throws(() => parent.at(0).map(paperMark))
  const t = state.map(paperMark).distanceTo(state.map(paperMark.clone().setZ(0.036)))
  assert.ok(Math.abs(t - kamiGauge) < 1e-12)
  assert.throws(() => state.map(paperMark.clone().setZ(0.036001)))
  assert.ok(state.grid(12).d.every((v) => Math.abs(v.length() - 0.036) < 1e-12))
})
test('both endpoints clear the screen but the uncorrected motion exceeds it', () => {
  for (const k of [221, 222]) assert.ok(comparePaper(path, parent, k).every((v) => v < 0.02))
  for (const eps of [0.001, 0.0001, 0.00005]) {
    const values = comparePaper(path, parent, 221 + locationInSpan, eps)
    values.forEach((v, i) => assert.ok(Math.abs(v - report.compression[i]) < 2e-7))
    assert.ok(values[0] < 0.02 && values[1] > 0.02012 && values[2] < 0.01973)
  }
})
// Interior probes found by optimizing principal stretch on the two
// analytical skins. Fixed material coordinates in 112-cell units,
// parent time fraction, side sign. This is a lower count of failures.
const probes = [
  [218, 0.28543684, 55.08791907, 0.49896916, -1],
  [221, 0.18955695, 55.06863534, 0.48184172, -1],
  [229, 0.90594795, 43.91233836, 0.52560699, 1],
  [230, 0.91960465, 43.91049283, 0.50136805, 1],
  [247, 5.67182588, 43.91421264, 0.49974609, 1],
  [254, 12.68326207, 47.09716599, 0.50098511, 1],
  [255, 12.63752141, 47.09870749, 0.48469386, 1],
  [256, 13.68590437, 47.09363211, 0.49897369, 1],
  [257, 13.82032435, 47.09464976, 0.50174011, 1],
  [270, 16.14497746, 47.13717979, 0.41529817, 1],
  [372, 34.14605242, 77.07326321, 0.50792699, 1],
  [373, 32.12246162, 79.14331181, 0.50407386, 1],
  [374, 32.11139049, 79.13900773, 0.5043938, 1],
  [375, 32.10666191, 79.11752114, 0.49303914, 1],
  [376, 31.25844838, 79.12709041, 0.50277727, 1],
  [408, 12.11578038, 34.53116402, 0.49075305, 1],
  [419, 9.94353562, 37.11274113, 0.50237967, 1],
  [423, 9.14729819, 33.85063591, 0.49809782, -1],
  [424, 9.23811662, 33.82590395, 0.50066787, -1],
  [429, 0.28053607, 47.85864537, 0.48056177, -1],
  [478, 0.0001, 98.49718321, 0.46004253, 1],
]
test('21 distinct parent spans have reproducible over-compression at fixed material points', () => {
  assert.equal(new Set(probes.map((v) => v[0])).size, 21)
  for (const [k, i, j, t, side] of probes) {
    assert.ok(path.edits.includes(k))
    const a = (i * 150) / 112,
      b = (j * 150) / 112
    const mark = new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)
    const old = parent.at((k + t) / parent.count),
      fixed = path.at(path.tick(k + t) / path.count)
    for (const h of [1e-4, 5e-5]) {
      assert.ok(compressionAt(old, side * 0.0355, h, mark) < 0.02)
      assert.ok(compressionAt(old, side * 0.036, h, mark) > 0.02)
      assert.ok(compressionAt(fixed, side * 0.036, h, mark) < 0.02)
    }
  }
})
test('the old return fails before the tuck at both gauges, even with the correct final order', () => {
  const start = returnOnset(0.072)
  assert.ok(start.back > 0.545 && start.back < 0.546 && start.front > 0.604 && start.front < 0.605)
  const a = oldTurn(0, 0.072),
    b = oldTurn(60, 0.072)
  assert.ok(Math.abs(a.compression - 0.036 / 0.042) < 1e-7)
  assert.ok(b.compression > 0.913 && b.extension > 1)
  assert.ok(oldTurn(60).extension < 1)
  const source = sequenceMesh(),
    s = spineMesh(source, true, undefined, 0.072)
  assert.equal(s.count, 244429)
  const xy = materialCoordinates(s, source.first.frame(0))
  const layers = section(s, xy, ...spineStation, s.frame(60), spinePlane)
  assert.equal(layers.map((v) => v.sector).join(''), '4123321458766785')
  assert.ok(
    layers.every((v, i) => v.tip === (i >= 4 && i < 12) && (!i || v.from > layers[i - 1].to)),
  )
})
test('the broad 72 µm crop stops before narrowing; the angular sweep and alignment have different limits', () => {
  const mesh = looseMesh(undefined, true, kamiGauge)
  assert.equal(mesh.count, 95310)
  assert.equal(mesh.steps, 72)
  assert.throws(() => mesh.frame(73))
  const [a, b] = broadSweep(0.072)
  assert.ok(a.min > 0.98012 && b.min > 0.98033 && a.max < 1.02 && b.max < 1.02)
  assert.ok(broadSweep(0.073)[0].min < 0.98)
  assert.ok(edgeLimit(0.072).worse > 5.22)
  assert.ok(Math.abs(returnReading(96).lateral) > 6.24)
})
