import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import {
  gatherAt,
  decodeGather,
  handover,
  receiverLoad,
  travel,
  gatherTimeline,
  gatherRig,
} from '../src/line/gather.ts'
import { checkGather } from '../src/line/gatherCheck.ts'
import { advance, path, gatherStart, gatherEnd, leafEnd, d, frame } from '../src/line/cycle.ts'
import { lineSheet } from '../scripts/lineSheet.ts'
import { fixture } from '../src/line/handoff.ts'
import { expandSquare, collapseBytes } from '../src/physics/square.ts'
import { kamiGauge } from '../src/physics/kami.ts'
const bytes = Uint8Array.from(readFileSync('public/physics/square.bin')).buffer
const s = decodeGather(bytes)
const read = (t: number) => gatherAt(t, s)
test('A04 72 µm path starts on A03 tray, terminates at all B09 poles after tilt', () => {
  const start = read(0),
    end = read(22)
  assert.equal(gatherStart, leafEnd + 1)
  assert.equal(fixture.datum, travel.datum)
  for (const x of [-10, 10])
    for (const y of [-80, 80])
      assert.ok(
        start.point(x, y).distanceTo(new Vector3(x - d.pitch, y, d.deck + kamiGauge)) < 1e-9,
      )
  const expected = lineSheet().poles(fixture.first),
    axis = new Vector3(1, 0, 0)
  for (let i = 0; i < expected.length; i += 3) {
    const p = new Vector3().fromArray(end.chart.net, i).applyAxisAngle(axis, end.rx)
    assert.ok(p.distanceTo(new Vector3().fromArray(expected, i)) < 1e-9)
  }
  assert.equal(end.x, 0)
  assert.equal(end.z, d.deck + fixture.datum)
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(expandSquare(collapseBytes(bytes))))
      .digest('hex'),
    '39a6a3b09b12ef85f3c8d4ee540c9688c6f4227c142fcd971b7b1eebb6f92f18',
  )
  assert.throws(() => read(-1))
  assert.throws(() => read(29))
})
test('A04 travels with its tray, stops before releasing supports and returns empty', () => {
  const stops = path.map((_, i) => i).filter((i) => path[i].gather !== undefined)
  assert.equal(stops.length, 29)
  assert.equal(stops.at(-1), gatherEnd)
  for (const [k, [, gate]] of gatherTimeline.entries()) {
    const j = stops[k]
    assert.equal(path[j].gate, !!gate)
    if (gate) assert.deepEqual(advance(j - 0.1, 2, 2), { time: j, halt: true })
  }
  const stopped = read(12)
  assert.ok(stopped.front.hold && stopped.rear.hold)
  for (let i = 0; i <= 220; i++) {
    const q = frame(gatherStart + i / 10),
      p = read(q.gather!)
    assert.ok(Math.abs(p.x - q.tray) < 1e-9)
    if (p.t >= 5) assert.ok(p.front.hold)
    if (p.t > 12) assert.ok(!p.rear.hold)
  }
  assert.deepEqual(gatherRig(read(28)), gatherRig(read(0)))
})
test('A04 full rigid sweep and material-cell envelope, including empty return collision regression', () => {
  const results = checkGather(s)
  assert.ok(results.minZ > 3.5 && results.cells === 10361344 && results.seal < 0.22)
  // End poses alone are clear. The A04 front post crosses the old shaft during transit.
  assert.throws(
    () => checkGather(s, { ballY: -78, ballZ: 84 }),
    /19 A04-front-guide handoff-sleeve/,
  )
  const park = travel.park
  try {
    travel.park = 138
    assert.throws(() => checkGather(s), /front-drive finger-1-post/)
  } finally {
    travel.park = park
  }
})
test('A04 holding screen includes the eccentric gravity moment during the entire tilt', () => {
  const q = handover(read(12))
  assert.ok(q.threshold > 7.35 && q.threshold < 7.36)
  for (let i = 0; i <= 180; i++) {
    const p = handover(read(16 + i / 90))
    assert.ok(p.need < q.threshold)
    assert.ok(Math.abs(p.threshold - q.threshold) < 1e-10)
  }
  assert.throws(() => handover(read(1)))
})

test('B09 lower support enters only after the trolley has docked, then retains its load', () => {
  const a = read(20),
    b = read(20.5),
    c = read(21),
    d = read(22),
    e = read(27)
  assert.equal(a.x, 0)
  assert.equal(a.receiver.y, 136)
  assert.equal(b.z, a.z)
  assert.equal(b.receiver.y, fixture.lowerY)
  assert.equal(c.receiver.hold, false)
  assert.ok(d.front.hold && d.receiver.hold)
  assert.ok(!e.front.hold && e.receiver.hold)
  assert.ok(read(23.5).front.z === read(23).front.z)
  assert.equal(read(23.5).front.y, -travel.park)
  const p = receiverLoad(e)
  // The installed 4 mm steel receiver has lower stiffness than the old 6 mm plate.
  assert.ok(Math.abs(p.sag - 0.075126) < 1e-6)
  assert.ok(p.clearance > 0.92 && p.need > 4.9 && p.need < 5)
  assert.ok(receiverLoad(e, 2000).clearance < 0)
  assert.throws(() => receiverLoad(a))
})
