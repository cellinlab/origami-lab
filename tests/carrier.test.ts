import assert from 'node:assert/strict'
import test from 'node:test'
import { loadFlow, loadCarrier, loadCarrierSlip, loadSlip } from '../physics/warp/readReform.ts'
import { carrier } from '../src/physics/carrier.ts'
import { fieldAt, history, sectionSlip, sourceAt } from '../src/physics/warp.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { classify, station } from '../src/physics/warpLayers.ts'
import { h, trials } from '../src/physics/warpLaw.ts'
import { chordMap } from '../src/physics/plyMap.ts'
import { materialLine, middleChord, skinGauges } from '../src/physics/warpProbe.ts'
import { scanBends } from '../src/physics/warpScan.ts'
import report from '../src/physics/carrierProbe.json' with { type: 'json' }

const flow = loadCarrier(),
  slip = loadCarrierSlip(),
  prior = loadFlow()
const stages = history(trials[1], flow, 'limited', slip)
const mesh = warpMesh(flow, true)
function close(a: number, b: number, e = 1e-9) {
  assert.ok(Math.abs(a - b) < e, a + ' vs ' + b)
}

test('the packet starts open and its offset direction follows the spline normal', () => {
  assert.throws(() => carrier(prior, new ArrayBuffer(4)))
  for (const k of [-1, 0.5, 61]) assert.throws(() => flow.wrap(k))
  assert.throws(() => flow.wrap(1)(14, 0, 0))
  assert.throws(() => flow.wrap(1)(0, -44, 0))
  for (let k = 0; k <= 60; k++) {
    const map = flow.wrap(k)
    for (const [u, l] of [
      [0, 0],
      [0.31, 2.13],
      [1.52, 7.23],
      [4.5, -6.1],
      [12.62, -42.2],
    ]) {
      const a = map(u, l, -0.126 - h),
        b = map(u, l, -0.126 + h),
        opposite = map(-u, l, -0.126 - h)
      if (!k) a.forEach((v, i) => close(v, [0.126 + h, l, u][i]))
      opposite.forEach((v, i) => close(v, i === 2 ? -a[i] : a[i]))
      const normal = b.map((v, i) => v - a[i])
      close(Math.hypot(...normal), 0.072)
      for (const [x, y] of [
        [1e-5, 0],
        [0, 1e-5],
      ]) {
        const p = map(u + x, l + y, -0.126),
          q = map(u - x, l - y, -0.126)
        close(normal.reduce((s, v, i) => s + v * (p[i] - q[i]), 0) / 2e-5, 0)
      }
    }
  }
})
test('the same refined packet and playback vertices are used by the comparison view and CCD', () => {
  const previous = warpMesh(prior, true)
  for (const [u, l, v] of mesh.refined().rows) {
    assert(Math.abs(u) < 13 && l >= -42.5 && l < 18.5 && Math.abs(v + 0.126) < 0.163)
    assert(Math.abs(u) <= (20.682873349706515 - l) * Math.tan(Math.PI / 16) + 0.47)
  }
  for (const k of [408, 441, 468]) {
    const buffer = Buffer.from(mesh.frame(k).positions.buffer)
    assert(buffer.equals(Buffer.from(previous.frame(k, flow.wrap).positions.buffer)))
    assert.equal(buffer.equals(Buffer.from(previous.frame(k).positions.buffer)), k === 408)
  }
})

test('the tapered old returns preserve the material inverse through both skins', () => {
  close(slip.maxShift, 0.32489013671875)
  close(slip.bound, 0.5088280969371456)
  for (const stock of trials) {
    const rows = history(stock, flow, 'limited', slip)
    for (const stage of rows.slice(409)) {
      const current = fieldAt(stage),
        original = fieldAt({ ...stage, interply: undefined })
      for (const [i, b] of stage.zones.entries()) {
        for (const s of [3, 3.1, 4, 4.5, 6, 12, 14, 14.1, 18, 30, 62.6, 63]) {
          const l = i < 3 ? -s : s
          const [u, width] = sectionSlip(stage, b, l)
          assert(h * Math.abs(u) < width && 2 * h * Math.abs(u) < b.width)
          if (s === 3 || s === 63) close(u, 0)
          if (!u) continue
          for (const t of [-width * 0.6, b.width * 0.25, b.width + width * 0.7]) {
            const d = b.lo + t
            for (const z of [-h, h]) {
              const p = { x: l * b.ny + d * b.nx, y: -l * b.nx + d * b.ny, z }
              assert(Math.abs(p.y) < p.x && Math.hypot(p.x, p.y) < 63)
              const a = current(sourceAt(stage, p, true)),
                b0 = original(p, false)
              close(a.x, b0.x)
              close(a.y, b0.y)
              close(a.z, b0.z)
            }
          }
        }
      }
    }
  }
})

test('all 121 final rays retain the tutorial order under all four shear settings', () => {
  const lines = station(mesh, true)
  assert.equal(lines.length, 121)
  for (const stock of [null, ...trials]) {
    const stage = history(stock ?? trials[0], flow, 'limited', slip)[468]
    const readings = classify(lines, stage, !!stock)
    assert.equal(readings.length, 121)
    for (const r of readings) assert(r.match && r.valid && r.order === '4123321458766785')
    close(Math.min(...readings.map((r) => r.gap)), 0.01075357412589728)
  }
})

test('the old maximum improves but the new maximum still fails the trial screen', () => {
  const old = history(trials[1], prior, 'limited', loadSlip())[468]
  const previous = chordMap(old, true),
    last = chordMap(stages[468], true)
  assert.deepEqual([previous.over, last.over, last.count], [12359, 389, 209418])
  assert.deepEqual(last.worst.span, { x: 19.9, y: 3.9, dx: 0.6, dy: -0.8 })
  close(last.worst.distance, 1.0464119955714544)
  close(materialLine(stages[468], previous.worst.span, true, 8192).total, 1.01863411, 1e-7)
  close(materialLine(stages[468], last.worst.span, true, 8192).total, 1.04663872, 1e-7)
  for (const gauge of [1, 5, 'rim', 'cross'] as const)
    for (const row of stages.slice(408)) assert(materialLine(row, gauge, true, 128).peak < 1.02)
})
test('the display retains both the first failed measurement and large thickness strains', () => {
  const data = report[2]
  assert.equal(data.length, 61)
  assert.equal(
    data.reduce((s, r) => s + r.over[1], 0),
    4132,
  )
  for (const k of [408, 443, 444, 468]) {
    const r = data[k - 408],
      { low, high, det } = scanBends(stages, k, k)
    close(low, r.low, 5.01e-7)
    close(high, r.high, 5.01e-7)
    assert(det > 0 && low < 0.15 && high > 1.8)
    assert.deepEqual(
      r.over,
      [false, true].map((v) => chordMap(stages[k], v).over),
    )
    assert.equal(r.over[1] > 0, k >= 444)
  }
})

test('the old crease already overstrains the skins at the open handoff', () => {
  assert.throws(() => skinGauges(stages[409]))
  for (const [i, g] of skinGauges(stages[408]).entries()) {
    const r = 0.042 + (i - 1) * h
    const chord = middleChord(stages[408], g)
    close(chord.length, 0.042 * Math.PI)
    close(chord.distance, 2 * r)
    close(materialLine(stages[408], g, true, 8192).total, r * Math.PI, 2e-9)
    const end = materialLine(stages[468], g, true, 8192)
    close(end.total, [0.0714568124, 0.1299858481, 0.1686631743][i])
    if (i === 2) {
      assert(chord.distance > chord.limit)
      for (const row of stages.slice(408)) assert(middleChord(row, g).excess > 0)
    }
  }
})
