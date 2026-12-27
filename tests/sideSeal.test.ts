import { closingFiles } from '../scripts/closing.ts'
import { extendForm } from '../src/line/closing.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { unpackForm } from '../src/line/preformSheet.ts'
import { sequence, open, formAt } from '../src/line/preform.ts'
import { formStart } from '../src/line/cycle.ts'
import { auditSideSeal } from '../scripts/sideSeal.ts'
import seal from '../src/line/sideSeal.json' with { type: 'json' }
import { contactRing, skirt, squeezeRange, boot } from '../src/line/sideSeal.ts'
import {
  atLip,
  commissioning,
  setLipTravel,
  advanceRun,
  initial,
  virtualInput,
  logCSV,
  precheck,
} from '../src/line/controller.ts'
import { inspectionCourse, prime } from '../src/line/inspection.ts'

const sheet = unpackForm(
  Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
)

test('B07 the old centre command leaves an open rim, both tracking slides cover all chord ends', () => {
  for (const gpu of [false, true]) {
    const { summary: s, rows } = auditSideSeal(sheet, gpu)
    if (!gpu) assert.deepEqual(s, seal)
    assert.ok(s.min - boot.depth < -1.2 && s.min > 0.149 && s.min < 0.15)
    assert.ok(s.max > 2.28 && s.max < 2.281 && s.radius < 1.36 && s.gap > 0.532)
    assert.equal(s.cuts, 90)
    for (const r of rows) assert.equal(r.sz, sequence[6 + open - r.k].sz)
  }
})
test('B07 the relaxed skirt approaches without stretching or dragging the sheet on vent', () => {
  for (const hand of ['left', 'right'] as const)
    for (const t of [4, 4.9, 5, 6, 23.5, 46, 155, 304, 305, 305.1, 306]) {
      const q = formAt(t)
      const ring = contactRing(
        hand,
        sheet.skin(Math.floor(q.k)),
        sheet.skin(Math.ceil(q.k)),
        q.k % 1,
      )
      const surface = skirt(hand, ring, q.sx, q.sy, q.sz)
      const seated = t >= 5 && t <= 305
      for (const [i, [p, m, h]] of surface.entries()) {
        assert.ok(p.z >= ring[i].z && p.z >= q.sz)
        assert.ok(m.z > p.z && m.z < h.z && Math.abs(h.z - q.sz - 6) < 1e-8)
        if (seated) assert.ok(p.distanceTo(ring[i]) < 1e-9)
        if (t === 4 || t === 306) assert.equal(p.z, q.sz)
      }
      if (seated) assert.ok(squeezeRange(ring, q.sz).min > 0)
    }
})
test('Neither positive feedback nor a fast-forward can bypass lip stroke preflight on either route', () => {
  for (const course of [commissioning, inspectionCourse(extendForm(sheet, closingFiles()))]) {
    const short = setLipTravel(course, 2)
    const stop = advanceRun(initial(), 1e6, virtualInput(), short)
    assert.equal(stop.phase, 'tripped')
    assert.equal(stop.pos, precheck)
    assert.equal(formAt(stop.pos - formStart).sides, false)
    assert.equal(formAt(stop.pos - formStart).sz, sequence[0].sz)
    assert.match(logCSV(stop, short), /侧吸唇行程不足,reject,.*2\.28079/)
    assert.deepEqual(atLip(short), stop)
    if (short.finish) assert.deepEqual(prime(short), stop)
    assert.equal(atLip(course, 'B-452-1').log.at(-1)?.result, 'timeout')
    assert.equal(atLip(course, 'B-454-1').pos, formStart + 6)
    const good = atLip(course)
    assert.equal(good.pos, formStart + 6 + seal.high)
    assert.equal(good.phase, 'moving')
    assert.deepEqual(
      advanceRun(good, 1e6, virtualInput(), course).log,
      advanceRun(initial(), 1e6, virtualInput(), course).log,
    )
  }
  for (const bad of [NaN, Infinity, -1, 0, 5]) assert.throws(() => setLipTravel(commissioning, bad))
})
