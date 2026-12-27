import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { lineSheet } from '../scripts/lineSheet.ts'
import data from '../src/line/preform.json' with { type: 'json' }
import { sequence, formAt, liftAt, formRig } from '../src/line/preform.ts'
import { validateForm, propLoad, interlocks, exposed } from '../src/line/preformCheck.ts'
import { unpackForm, readSite, edgeX } from '../src/line/preformSheet.ts'
import { decodeGather } from '../src/line/gather.ts'
import { program } from '../src/line/handoff.ts'
import { advance, formStart, formEnd, frame, d } from '../src/line/cycle.ts'

const bytes = readFileSync('public/physics/preform.bin')
const sheet = unpackForm(Uint8Array.from(gunzipSync(bytes)).buffer)
test('B07 preserves every 72 µm pole through both folds, reopening and the B09 pickup', () => {
  const reference = lineSheet(),
    plan = program(reference)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), data.hash)
  for (let k = 0; k <= 162; k++) {
    const src = reference.poles(k)
    assert.ok(sheet.poles(k).every((v, i) => v === src[i]))
  }
  assert.throws(() => sheet.poles(163))
  assert.throws(() => unpackForm(new ArrayBuffer(12)))
  assert.deepEqual(sheet.skin(148), sheet.skin(0))
  const target = plan.nodes[plan.marks[2]]
  const end = sequence[liftAt]
  assert.equal(end.k, target.k)
  assert.ok(Math.hypot(end.y - target.y, end.z - d.deck - target.z) < 1e-10)
  const tip = readSite(sheet.skin(end.k), 'tip').z - readSite(sheet.skin(0), 'tip').z
  assert.ok(Math.abs(tip - 11.77) < 0.005)
  assert.ok(Math.abs(Math.abs(edgeX(sheet.skin(34))) - 32.22) < 0.005)
})
test('B07 axes share the global clock and the receiver remains until after the return', () => {
  assert.equal(frame(formStart - 1).gather, 27)
  assert.equal(frame(formEnd + 0.5).gather, 27.5)
  assert.equal(frame(formEnd + 1).gather, 28)
  assert.equal(sequence.length, formEnd - formStart + 1)
  for (const [i, node] of sequence.entries()) {
    const j = formStart + i
    if (node.gate) assert.deepEqual(advance(j - 0.01, 2, 9), { time: j, halt: true })
    if (j === formEnd) continue
    const f = frame(j + 0.25),
      p = formAt(f.form!)
    assert.ok(Math.abs(f.z + d.deck - p.z) < 1e-10 && Math.abs(f.y - p.y) < 1e-10)
    assert.equal(f.tray, 0)
    interlocks(p)
  }
  assert.deepEqual(formRig(sequence[0]), formRig(sequence.at(-1)!))
  assert.throws(() => interlocks({ ...sequence[40], sides: false }), /grip/)
  assert.throws(() => interlocks({ ...sequence[liftAt], prop: true }), /layer/)
  assert.throws(() => interlocks({ ...sequence[40], sx: 28.99 }), /limits/)
  assert.throws(() => formAt(-0.01))
  assert.ok(propLoad().margin > 0.449)
  assert.ok(propLoad(2000, 1.2e-6).margin < 0)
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
  assert.equal(audit.cells, 202496 * 192)
  assert.equal(audit.rays, 40474)
  assert.ok(audit.drift7 < 0.057 && audit.seatMove < 0.078)
  assert.ok(audit.minBoot > 2 && audit.maxBoot < 8.51)
  assert.ok(audit.upper > 7.77 && audit.lower > 5.61)
})
