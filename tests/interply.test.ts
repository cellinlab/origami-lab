import assert from 'node:assert/strict'
import test from 'node:test'
import { loadFlow, loadSlip } from '../physics/warp/readReform.ts'
import { interply } from '../src/physics/interply.ts'
import { history, fieldAt, sourceAt } from '../src/physics/warp.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { classify, station } from '../src/physics/warpLayers.ts'
import { trials } from '../src/physics/warpLaw.ts'
import { chordMap, firstFailures } from '../src/physics/plyMap.ts'
import { middleChord, materialLine, strain } from '../src/physics/warpProbe.ts'
const flow = loadFlow(),
  slip = loadSlip()
const control = history(trials[1], flow, 'limited')
const moved = history(trials[1], flow, 'limited', slip)
const close = (a: number, b: number, e = 1e-10) => assert(Math.abs(a - b) < e, a + ' vs ' + b)

test('all extended spline grids contract, preserve the sector and invert at all knots', () => {
  assert.throws(() => interply(new ArrayBuffer(32)))
  assert.throws(() => slip.frame(61))
  assert.throws(() => slip.frame(-1))
  const bad = new ArrayBuffer(805488)
  new DataView(bad).setInt16(6, 32000, true)
  assert.throws(() => interply(bad), /fold over/)
  close(slip.bound, 0.9482507105170215)
  assert(slip.maxShift < 0.4)
  for (let i = 0; i <= 60; i++) {
    const { trace, label } = slip.frame(i)
    for (const r of [3, 4.13, 16.61, 20, 34.72, 62.8, 63]) {
      for (const t of [0, 0.01, 0.27, 0.4, 0.75, 0.99, 1]) {
        const a = (t * Math.PI) / 4
        const p = { x: r * Math.cos(a), y: r * Math.sin(a), z: 0.036 }
        const q = label(p),
          v = trace(q),
          u = label({ ...p, y: -p.y })
        if (!i || r === 3 || r >= 62.8) assert.deepEqual(q, p)
        if (t === 0) close(q.y, 0)
        if (t === 1) close(q.x, q.y)
        close(u.x, q.x)
        close(u.y, -q.y)
        close(v.x, p.x)
        close(v.y, p.y)
        close(v.z, p.z)
      }
    }
  }
})

test('the prescribed motion starts only after the handoff and respects the through-thickness shear order', () => {
  for (let k = 0; k <= 408; k++) assert(!moved[k].interply)
  for (let k = 409; k <= 468; k++) {
    const movedAt = fieldAt(moved[k]),
      original = fieldAt(control[k])
    for (const active of [false, true])
      for (const z of [-0.036, 0, 0.036])
        for (const y of [-0.08, 4.1, 9.1, 12.7]) {
          const raw = { x: 21, y, z }
          const p = sourceAt(moved[k], raw, active)
          const a = movedAt(p, active),
            b = original(raw, false)
          close(a.x, b.x)
          close(a.y, b.y)
          close(a.z, b.z)
        }
  }
  const q = { x: 16.6, y: 3.3, z: 0 }
  const links = [35, 38, 40, 43, 44, 45, 35].map((i) => slip.frame(i).label(q))
  close(links[1].y, (links[2].y * 3 + links[0].y * 2) / 5)
  close(links[4].x, (links[3].x + links[5].x) / 2)
  assert.deepEqual(links[0], links[6])
})

test('all 121 terminal rays still cross the sixteen plies in the intended order', () => {
  const lines = station(warpMesh(flow, true), true)
  assert.equal(lines.length, 121)
  for (const stock of [null, ...trials]) {
    const stage = history(stock ?? trials[0], flow, 'limited', slip)[468]
    for (const row of classify(lines, stage, !!stock)) {
      assert(row.match && row.valid && row.gap > 0)
      assert.equal(row.order, '4123321458766785')
    }
  }
})
test('the four old gauges hold, but the wider independent grid still falsifies a 2% strain limit', () => {
  for (const gauge of [5, 1, 'rim', 'cross'] as const) {
    for (const s of moved.slice(408)) assert(materialLine(s, gauge, true, 128).peak < 1.02)
  }
  close(materialLine(moved[468], 'cross', true, 8192).total, 1.00741414948)
  assert.throws(() => chordMap(moved[324]))
  const a = chordMap(control[468]),
    b = chordMap(moved[468])
  assert.deepEqual([a.count, b.count, a.over, b.over], [209418, 209418, 13935, 8591])
  close(a.worst.distance, 1.10886760654)
  close(b.worst.distance, 1.06894364456)
  for (const [k, s] of b.samples.entries()) {
    if (!s || k % 137) continue
    close(s.distance, middleChord(moved[468], s.span).distance)
  }
  const line = b.worst.span
  assert.deepEqual(line, { x: 16.3, y: 3.3, dx: 1, dy: 0 })
  assert.equal(
    moved.findIndex((s, i) => i >= 408 && middleChord(s, line).excess > 0),
    435,
  )
  close(materialLine(moved[468], line, true, 8192).total, 1.07713185052)
  const point = strain(fieldAt(moved[468]), { x: 16.8, y: 3.3, z: 0 })
  assert(point.det > 0 && point.hi > 1.02)
})

test('no earlier 1 mm chord exceeds the screen on either playback grid', () => {
  for (const [i, rows] of [control, moved].entries()) {
    const first = firstFailures[0][i]
    for (let j = 408; j < first; j++) assert.equal(chordMap(rows[j]).over, 0)
    const map = chordMap(rows[first])
    assert(map.over > 0)
    close(map.worst.distance, [1.02058371259, 1.02118657579][i])
  }
})

test('inserting midpoints finds stretches that are hidden by the endpoint chords', () => {
  for (const [i, rows] of [control, moved].entries()) {
    const first = firstFailures[1][i]
    for (let k = 408; k < first; k++) assert.equal(chordMap(rows[k], true).over, 0)
    const { worst } = chordMap(rows[first], true)
    close(worst.distance, [1.0207921221044, 1.02141233200186][i])
    if (i) assert(middleChord(rows[first], worst.span).distance < 1.02)
    close(materialLine(rows[first], worst.span, true, 2).total, worst.distance)
    const last = chordMap(rows[468], true)
    assert.equal(last.over, [14871, 12359][i])
    close(last.worst.distance, [1.11491658011759, 1.0791856003301][i])
    const curve = materialLine(rows[468], last.worst.span, true, 8192)
    assert(curve.total >= last.worst.distance)
  }
})
