import { diskAudit, visibleDiskFace } from '../src/line/contactDisk.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { lineSheet } from '../scripts/lineSheet.ts'
import data from '../src/line/preform.json' with { type: 'json' }
import {
  sequence,
  formAt,
  liftAt,
  formRig,
  railMin,
  turn,
  peak,
  open,
  lastKnot,
  trialKnot,
  heldAt,
  clampAt,
  detachAt,
  exchangeAt,
  releaseAt,
  insertAt,
  formLast,
  sideLoad,
  sideAt,
} from '../src/line/preform.ts'
import {
  checkTransfer,
  validateForm,
  propLoad,
  interlocks,
  exposed,
} from '../src/line/preformCheck.ts'
import { unpackForm, readSite, edgeX } from '../src/line/preformSheet.ts'
import {
  installedProbe,
  probeDeflection,
  probeRig,
  rodHome,
  fixture as f,
} from '../src/line/probe.ts'
import { decodeGather, gatherAt, gatherRig } from '../src/line/gather.ts'
import { program } from '../src/line/handoff.ts'
import { advance, formStart, formEnd, frame, d } from '../src/line/cycle.ts'

const bytes = readFileSync('public/physics/preform.bin')
const sheet = unpackForm(Uint8Array.from(gunzipSync(bytes)).buffer)
test('B07 keeps the A04 entry and B09 proof lift exact while extending both precreases', () => {
  const reference = lineSheet(),
    plan = program(reference)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), data.hash)
  for (let k = 0; k <= reference.count; k++) {
    if (k > 34 && k < 148) continue
    const src = reference.poles(k)
    assert.ok(sheet.poles(k <= 34 ? k : open + k - 148).every((v, i) => v === src[i]))
  }
  assert.throws(() => sheet.poles(lastKnot + 127))
  assert.throws(() => unpackForm(new ArrayBuffer(12)))
  assert.equal(sheet.turn, turn)
  assert.equal(sheet.peak, peak)
  assert.equal(sheet.open, open)
  for (let i = 0; i <= peak; i++) assert.equal(sheet.poles(open - i), sheet.poles(i))
  assert.ok(Math.abs(Math.abs(edgeX(sheet.skin(turn))) - 22.18) < 0.005)
  assert.ok(Math.abs(edgeX(sheet.skin(34))) - Math.abs(edgeX(sheet.skin(turn))) > 10)
  const target = plan.nodes[plan.marks[2]]
  const end = sequence[liftAt]
  assert.equal(end.k - open, target.k - 148)
  assert.ok(Math.hypot(end.y - target.y, end.z - d.deck - target.z) < 1e-10)
  const tip = readSite(sheet.skin(end.k), 'tip').z - readSite(sheet.skin(0), 'tip').z
  assert.ok(Math.abs(tip - 11.77) < 0.005)
  assert.ok(Math.abs(Math.abs(edgeX(sheet.skin(34))) - 32.22) < 0.005)
})
test('B07 and B11 share the global clock, with the receiver parked before transit', () => {
  assert.equal(frame(formStart - 1).gather, 27)
  assert.equal(frame(formEnd + 0.5).gather, 28)
  assert.equal(frame(formEnd + 1).gather, 28)
  assert.equal(sequence.length, formEnd - formStart + 1)
  for (const [i, node] of sequence.entries()) {
    const j = formStart + i
    if (node.gate) assert.deepEqual(advance(j - 0.01, 2, 9), { time: j, halt: true })
    if (j === formEnd) continue
    const f = frame(j + 0.25),
      p = formAt(f.form!)
    assert.ok(
      Math.abs(f.z + d.deck - (p.cart ? p.cz : p.z)) < 1e-10 &&
        Math.abs(f.y - (p.cart ? p.cy : p.y)) < 1e-10,
    )
    assert.equal(f.tray, p.cart)
    interlocks(p)
  }
  assert.deepEqual(formRig(sequence[0]), formRig(sequence.at(-1)!))
  assert.throws(() => interlocks({ ...sequence[40], sides: false }), /grip/)
  assert.throws(() => interlocks({ ...sequence[liftAt], prop: true }), /layer/)
  assert.throws(() => interlocks({ ...sequence[40], sx: railMin + 4.99 }), /limits/)
  assert.throws(() => formAt(-0.01))
  assert.ok(propLoad().margin > 0.449)
  assert.ok(Math.abs(propLoad(2000, 1.2e-6).sag - 2.011498) < 1e-6)
})
test('B07 rejects a moving obstruction between two clear endpoint rays', () => {
  const point = { a: new Vector3(), b: new Vector3(), ids: [3] }
  const triangle = (x: number, z: number) => Float64Array.of(x - 1, -1, z, x + 1, -1, z, x, 1, z)
  for (const side of [1, -1]) {
    const a = triangle(-3, side),
      b = triangle(3, side)
    for (const p of [a, b]) assert.ok(exposed(point, side, p, p, 0, 1, 2))
    assert.equal(exposed(point, side, a, b, 0, 1, 2), false)
    assert.ok(exposed(point, -side, a, b, 0, 1, 2))
  }
})
test('B07 all swept rigid boxes, closed skin triangles and active contact markers', () => {
  const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
  const audit = validateForm(sheet, spline)
  assert.equal(audit.cells, 202496 * detachAt)
  assert.ok(audit.minCup > 1.6 && audit.tongue > 1.42 && audit.liftedDrift < 0.641)
  assert.equal(audit.rays, 87514)
  assert.ok(audit.drift7 < 0.042 && audit.seatMove < 0.006)
  assert.ok(audit.minBoot > 2 && audit.maxBoot < 8.86)
  assert.ok(audit.upper > 8.18 && audit.lower > 6.21)
})
test('B07 rejects the previous contact footprint and preserves room on both 42 mm guides', () => {
  const a = diskAudit(sheet)
  assert.deepEqual(a.faces, [41, 41])
  assert.equal(a.patches, 12218)
  assert.throws(() => diskAudit(sheet, [[50, -52, 1.6]]), /disk obstructed|disk turned away/)
  assert.ok(sequence[sideAt].sx - 5 < 24)
  for (const q of sequence) assert.ok(q.sx - 5 - railMin > 2.3)
})
test('A triangle traversing the inside of a suction patch blocks a vertical approach', () => {
  const face = (x: number, z: number) => [
    new Vector3(x - 1, 0, z),
    new Vector3(x + 1, 0, z),
    new Vector3(x, 1, z),
  ]
  const target = { ids: [0, 1, 2], a: face(0, 0), b: face(0, 0) }
  for (const z of [-0.072, 0.072]) {
    const other = { ids: [3, 4, 5], a: face(-4, z), b: face(4, z) }
    assert.equal(visibleDiskFace(target, other), z < 0)
  }
})
test('B07 lateral holding screen uses bore area and a simultaneous pull and shear load', () => {
  const { capacity, need, mu } = sideLoad()
  assert.ok(Math.abs(need - 9.846675) < 1e-6 && capacity > 6.09)
  assert.equal(sideLoad(9.8).pass, false)
  assert.equal(sideLoad(9.9).pass, true)
  assert.ok(sideLoad(12, 5, mu / 2).capacity < capacity)
  assert.equal(sideLoad(12, 5, mu, 0.75).capacity, capacity / 4)
  assert.throws(() => sideLoad(1, 0, 0))
  assert.throws(() => sideLoad(NaN))
})

test('B09 enters after the lift, vents under dual support and hands off at the B10 pose', () => {
  const { nodes, marks } = program(lineSheet())
  for (let j = marks[2]; j < nodes.length; j++) {
    const t =
      liftAt + 1 + j - marks[2] + Number(j > marks[4]) + (j > marks[7] ? clampAt - heldAt : 0)
    const q = sequence[t],
      p = nodes[j]
    assert.equal(q.k - open, p.k - f.first)
    for (const key of ['y', 'z', 'ballY', 'ballZ'] as const)
      assert.ok(Math.abs(q[key] - p[key] - (key.endsWith('Z') || key === 'z' ? d.deck : 0)) < 1e-10)
  }
  assert.equal(sequence[exchangeAt].ballZ - sequence[insertAt].ballZ, 5)
  assert.ok(sequence[exchangeAt].tip && sequence[exchangeAt].rod)
  assert.ok(!sequence[releaseAt].tip && sequence[releaseAt].rod)
  assert.equal(sequence[heldAt].k, lastKnot)
  assert.equal(sequence[clampAt + 1].ballZ - sequence[clampAt].ballZ, 20)
  assert.equal(sequence[liftAt].k, trialKnot)
  assert.equal(sequence[formLast].ballY, rodHome.ballY)
  assert.deepEqual(probeRig(sequence[0]), probeRig(sequence[formLast]))
  for (const t of [exchangeAt, heldAt]) {
    assert.equal(advance(formStart + t - 0.1, 1, 9).time, formStart + t)
    const q = formAt(t - 0.5)
    assert.ok(Math.abs(q.ballZ - (sequence[t].ballZ + sequence[t - 1].ballZ) / 2) < 1e-10)
  }
  assert.throws(
    () => checkTransfer(sequence[insertAt], { ...sequence[exchangeAt], tip: false }, exchangeAt),
    /before support/,
  )
  assert.throws(
    () =>
      checkTransfer(
        sequence[exchangeAt],
        { ...sequence[exchangeAt + 1], rod: false },
        exchangeAt + 1,
      ),
    /rod lost/,
  )
  assert.throws(
    () => checkTransfer(sequence[releaseAt - 1], { ...sequence[releaseAt], z: 150 }, releaseAt),
    /upper not clear/,
  )
})
test('The original receiver interferes at the end of step 9 even at one actual mesh vertex', () => {
  const s = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
  const tongue = gatherRig(gatherAt(27, s)).find((p) => p.id === 'A04-tongue-slide')!
  const top = tongue.center[2] + tongue.size[2] / 2
  const v = sheet.skin(lastKnot)
  let z = Infinity
  for (let j = 0; j < v.length; j += 3)
    if (Math.abs(v[j]) < 10 && v[j + 1] > -46 && v[j + 1] < 174) z = Math.min(z, v[j + 2] + 80)
  assert.ok(z < 51 && z > 45)
  assert.ok(z - top > 1.42)
})

test('Installed B09 beam screen agrees with direct integration including the insert', () => {
  for (const cfg of [installedProbe, { ...installedProbe, sleeve: 10, reach: 120 }]) {
    const q = probeDeflection(0.1, cfg)
    const R = cfg.sleeve / 2,
      r = cfg.shaft,
      b = cfg.reach
    let shear = 0.1 + 0.0003 * 9.80665,
      moment = 0,
      deflection = 0
    const dx = 0.01
    for (let i = 0; i < 24400; i++) {
      const x = (i + 0.5) * dx
      const fill = x < b + 18 ? 0 : (R - 1) ** 2
      const w = 9.80665 * 7.85e-6 * Math.PI * (x < b ? r * r : R * R - fill)
      const inertia = (Math.PI / 4) * (x < b ? r ** 4 : R ** 4 - (R - 1) ** 4)
      deflection += (x * (moment + (shear * dx) / 2 + (w * dx ** 2) / 8) * dx) / (200000 * inertia)
      moment += dx * (shear + (w * dx) / 2)
      shear += dx * w
    }
    assert.ok(Math.abs(deflection - q.total) < 1e-9)
  }
  assert.ok(probeDeflection().total < 0.018)
  assert.ok(probeDeflection(0.2).total > 0.02)
  assert.throws(() => probeDeflection(-1))
})
