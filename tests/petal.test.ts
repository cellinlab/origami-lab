import { strict as assert } from 'node:assert'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import {
  decodePetal,
  residuals,
  compromise,
  gatherKnot,
  retained,
  readings,
  witnessKnot,
  compression,
  resolution,
} from '../src/physics/petal.ts'
import { decodeSquare } from '../src/physics/square.ts'
import { decodeCorner, original } from '../src/physics/corner.ts'
import { limits, measureMarks, probeMarks } from '../src/physics/marks.ts'
import baseline from '../src/physics/petal.json' with { type: 'json' }
import trial from '../src/physics/retained.json' with { type: 'json' }
import report from '../src/physics/gather.json' with { type: 'json' }
import { Vector3 } from 'three'

const bytes = (name: string) => readFileSync('public/physics/' + name + '.bin')
const sha = (name: string) => createHash('sha256').update(bytes(name)).digest('hex')
const read = (name: string) => Uint8Array.from(bytes(name)).buffer
const expand = (name: string) => Uint8Array.from(gunzipSync(bytes(name))).buffer
const base = expand('petal'),
  tail = expand('retained')
const loose = decodePetal(base),
  fixed = decodePetal(retained(base, tail))
const close = (x: number, y: number, d = 1e-7) => assert.ok(Math.abs(x - y) < d, x + ' vs ' + y)
test('one intact 150 mm sheet leaves the final square knot on both branches', () => {
  const square = decodeSquare(read('square'))
  const seam = square.at(square.end)
  assert.equal(sha('retained'), trial.tail)
  for (const [path, report] of [
    [loose, baseline],
    [fixed, trial],
  ] as const) {
    assert.equal(report.parent, sha('square'))
    assert.equal(report.hash, sha('petal'))
    assert.equal(path.count, report.count)
    assert.equal(resolution, report.resolution)
    assert.equal(path.times.at(-1), 9)
    assert.ok(report.pairs > 20e6)
    const first = path.at(0)
    for (let i = 0; i <= 16; i++)
      for (let j = 0; j <= 16; j++) {
        const v = original('wing', (i * 150) / 16, (j * 150) / 16)
        const a = seam.frame(v),
          b = first.frame(v)
        close(a.center.distanceTo(b.center), 0, 1e-10)
        close(a.normal.distanceTo(b.normal), 0, 1e-10)
      }
    for (let k = 0; k <= path.tip; k++) assert.deepEqual(path.poles(k), path.poles(path.open - k))
    assert.deepEqual(path.poles(path.open), path.poles(0))
  }
})
test('transient back-surface compression at a specific material location', () => {
  for (const h of [1e-3, 1e-4, 1e-5]) {
    const { before, after, omitted, actual } = compression(fixed, h)
    assert.ok(before > 0.98 && after > 0.98)
    close(omitted, 0.9792805893, 1e-6)
    close(actual, 0.98062505, 1e-6)
  }
  assert.ok(witnessKnot > fixed.open && witnessKnot < fixed.open + 144)
})
test('stabilizing buried corners improves retention but sacrifices lift travel', () => {
  const target = new Vector3(0, 150 - 75 / Math.SQRT2, 0)
  for (const [path, report] of [
    [loose, baseline],
    [fixed, trial],
  ] as const) {
    const trace = Array.from({ length: path.count + 1 }, (_, k) => readings(path, k))
    close(Math.max(...trace.map((r) => r.dz)), report.peak)
    close(trace[report.top].dz, 76.19483, 0.00001)
    close(Math.max(...trace.slice(path.open).map((r) => r.other)), report.maxDrift)
    assert.ok(report.end.rear < 1)
    const s = path.at(1)
    const frame = (a: number, b: number) => s.frame(original('wing', a, b))
    const probed = probeMarks('wing', frame)
    assert.equal(probed.excluded, 337)
    assert.ok(probed.meanDiameter > 3 && probed.meanDiameter < 5)
    const p = path.points(path.count)
    close(p[1].x, -p[2].x)
    close(p[1].y, p[2].y)
    close(p[1].z, p[2].z)
    assert.ok(p[0].distanceTo(target) > 30)
  }
  for (let k = 0; k <= fixed.open + 144; k++) assert.deepEqual(fixed.poles(k), loose.poles(k))
  assert.ok(trial.maxDrift < 4 && baseline.maxDrift > 18)
  assert.ok(
    fixed.points(fixed.count)[0].distanceTo(target) >
      loose.points(loose.count)[0].distanceTo(target),
  )
})
test('eight material marks fail to stack even when the beak angle approaches the lesson', () => {
  const neck = decodeCorner(read('neck'), 'neck')
  const mid = limits('neck')
  close(mid.required, 0.05382894)
  assert.ok(mid.tilt > 57)
  for (const time of [16, 16.2, 17]) {
    const { frame } = neck.at(time === 17 ? 1 : neck.times.indexOf(time) / neck.count)
    const stats = probeMarks('neck', frame)
    assert.equal(stats.excluded, 441)
    assert.ok(stats.minTilt > 44.8)
    if (time === 17) {
      close(measureMarks('neck', frame).diameter, 11.14732743)
      close(stats.meanDiameter, 11.3486154)
    }
  }
})
test('reject a mismatched suffix, broken mirror or timeline and invalid samples', () => {
  assert.throws(() => retained(base, tail.slice(0, -8)))
  const damaged = tail.slice(0)
  new Uint32Array(damaged)[1]++
  assert.throws(() => retained(base, damaged))
  assert.throws(() => decodePetal(base.slice(0, -4)))
  const corrupt = base.slice(0)
  const data = new DataView(corrupt)
  const offset = 16 + 8 * 115 * 115 * 3
  data.setInt32(offset + 8, 1, true)
  assert.throws(() => decodePetal(corrupt), /symmetry/)
  data.setFloat64(offset, NaN, true)
  assert.throws(() => decodePetal(corrupt), /timeline/)
  assert.throws(() => fixed.at(NaN))
  assert.throws(() => fixed.poles(0.3))
  assert.throws(() => fixed.points(fixed.count + 1))
})

const extra = expand('gather')
const gathered = decodePetal(retained(base, tail), extra)
test('settling holds step 9 on the original retained sheet without replacing any knot', () => {
  assert.equal(sha('gather'), report.gather)
  assert.equal(sha('retained'), report.tail)
  assert.equal(sha('petal'), report.hash)
  assert.equal(gathered.held, fixed.count)
  assert.equal(gathered.count, 465)
  assert.equal(report.count, gathered.count)
  for (let i = 0; i <= fixed.count; i++) assert.deepEqual(gathered.poles(i), fixed.poles(i))
  for (let i = fixed.count; i <= gathered.count; i++)
    assert.equal(gathered.times[gathered.order[i]], 9)
  const bad = extra.slice(0)
  new Int32Array(bad, 16, 3)[1]++
  assert.throws(() => decodePetal(retained(base, tail), bad), /seam/)
  assert.throws(() => decodePetal(base, extra), /seam/)
  assert.throws(() => decodePetal(retained(base, tail), extra.slice(0, -4)), /dimensions/)
})

test('a second compression excursion at the free edge needs the repaired midpoint', () => {
  for (const h of [0.001, 0.0001, 0.00001]) {
    const { before, after, omitted, actual } = compression(gathered, h, gatherKnot)
    assert.ok(Math.min(before, after) > 0.98)
    close(omitted, 0.9794700853, 1e-6)
    close(actual, 0.980584997, 1e-6)
  }
  assert.throws(() => compression(fixed, 1e-4, gatherKnot))
})

test('the tip and side close further but the center bows away before the end', () => {
  const old = residuals(gathered, gathered.held)
  const last = residuals(gathered, gathered.count)
  assert.deepEqual([old, last], report.residual)
  close(last.wing, 21.9980008)
  close(last.side, 21.38586868)
  close(last.hub, 43.75976436)
  assert.ok(last.hub > old.hub && last.side < old.side && last.wing < old.wing)
  const best = compromise(gathered)
  assert.deepEqual(best, report.best)
  close(best.frame, 400.68531074)
  close(best.worst, 32.18699832)
  const p = residuals(gathered, best.frame)
  close(p.hub, p.wing)
  assert.ok(p.side < p.hub)
  assert.throws(() => compromise(fixed))
  let drift = 0
  for (let i = gathered.held; i <= gathered.count; i++) {
    const worst = Math.max(...Object.values(residuals(gathered, i)))
    assert.ok(worst > best.worst && worst <= old.wing)
    drift = Math.max(drift, readings(gathered, i).other)
  }
  close(drift, report.maxDrift)
  const pose = gathered.at(1)
  close(probeMarks('wing', (a, b) => pose.frame(original('wing', a, b))).meanDiameter, 3.37096255)
})
