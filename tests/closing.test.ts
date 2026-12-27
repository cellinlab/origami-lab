import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3, Triangle } from 'three'
import { closingFiles } from '../scripts/closing.ts'
import { bridge, closingStop, frontGuide, frontRod, relief } from '../src/line/bridge.ts'
import { foldedAt, sequence } from '../src/line/preform.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { blocks as manifest, extendForm, strokes, inspect } from '../src/line/closing.ts'
import { prime, branch, inspectedFrame, inspectionCourse } from '../src/line/inspection.ts'
import { advanceRun, initial, virtualInput, logCSV } from '../src/line/controller.ts'

const base = unpackForm(
  Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
)
const blocks = closingFiles()
const sheet = extendForm(base, blocks)
const course = inspectionCourse(sheet)
const arm = bridge(sheet)
test('Closure inherits the sheet and all hardware at the last supported clamp pose', () => {
  assert.equal(branch, 1137)
  assert.deepEqual(sequence[foldedAt], closingStop(0))
  assert.deepEqual(arm.parts(foldedAt, 0), bridge(base).parts(foldedAt))
  assert.equal(inspectedFrame(branch + 7.5).form, foldedAt)
  assert.equal(inspectedFrame(branch + 7.5).closing, 7.5)
  assert.throws(() => arm.parts(foldedAt + 1, 1), /locked/)
  assert.throws(() => sheet.skin(sheet.last + 1, 1), /flip/)
  assert.throws(() => extendForm(base, blocks.slice(1)), /input/)
  const bad = blocks[0].slice(0)
  new Int32Array(bad)[4]++
  assert.throws(() => extendForm(base, [bad, ...blocks.slice(1)]), /seam/)
})
test('Old guide and unrelieved wing pad both fail on the original material', () => {
  const q = closingStop(770 - 510)
  const v = sheet.skin(q.k)
  const vertex = (j: number) => new Vector3().fromArray(v, j * 3)
  const pad = arm.pose(q)[1]
  const old = pad.ends[0]
    .clone()
    .addScaledVector(pad.point.clone().sub(pad.ends[0]).normalize(), relief)
  const face = new Triangle(vertex(3634), vertex(3859), vertex(3860))
  const dist = (c: Vector3) => face.closestPointToPoint(c, new Vector3()).distanceTo(c)
  assert.ok(dist(old) < 1.778)
  assert.ok(dist(pad.ends[0]) > 1.78 && dist(pad.ends[0]) < 1.8)
  const front = arm.pose(closingStop(strokes))[3]
  const reach = Math.min(...front.ends.map((p) => p.x + frontRod))
  assert.ok(reach < 66 && reach > frontGuide + 4.89)
})
test('All four ordered stacks are still far from flat', () => {
  const first = inspect(sheet, 0),
    end = inspect(sheet, strokes)
  assert.equal(first.gap, null)
  assert.equal(inspect(sheet, 218).gap, null)
  assert.ok(inspect(sheet, 219).gap! > 17.26)
  assert.equal(strokes, 382)
  assert.ok(Math.abs(first.offset - 23.62086555) < 1e-7)
  assert.ok(Math.abs(end.offset - 12.33947241) < 1e-7)
  assert.ok(Math.abs(end.gap! - 6.16441983) < 1e-7)
  assert.ok(end.rows.every((r) => r.passes.join() === '1,2,3,4'))
  assert.equal(end.pass, false)
  for (let i = 0; i < strokes; i++) assert.equal(inspect(sheet, i + 0.5).pass, false)
})
test('Good feedback cannot authorize a flip and fast-forward cannot bypass a missing input', () => {
  const run = advanceRun(initial(), 1e6, virtualInput(), course)
  assert.equal(run.phase, 'tripped')
  assert.equal(run.pos, 1536)
  assert.equal(run.log.at(-1)?.result, 'reject')
  assert.match(logCSV(run, course), /B09-Q,1536,sheet,.*reject,0,12\.339\d+,6\.164/)
  assert.deepEqual(advanceRun(run, 1e6, virtualInput(), course), run)
  assert.deepEqual(advanceRun(prime(course), 1e6, virtualInput(), course), run)
  for (const g of course.gates.slice(0, -1)) {
    const s = advanceRun(prime(course, g.id), 1e6, virtualInput(g.id, course), course)
    assert.equal(s.phase, 'tripped')
    assert.equal(s.pos, g.at)
    assert.equal(s.log.at(-1)?.result, 'timeout')
  }
})

import {
  nipAt,
  nipRig,
  rollAt,
  pressed,
  touch,
  clear,
  dock,
  punch,
  released,
  peak,
  probeAt,
} from '../src/line/nip.ts'
test('Independent Z slides support first and unload before the forward stroke reverses', () => {
  assert.deepEqual(nipRig(0), nipRig(clear))
  assert.equal(prime(course, '', 'press').pos, branch + dock)
  assert.equal(prime(course, '', 'clamped').pos, branch + pressed)
  assert.equal(nipAt(touch - 1).hi, 138)
  assert.equal(nipAt(touch - 1).lo, nipAt(touch).lo)
  assert.ok(Math.abs(nipAt(touch + 1).lo - nipAt(touch).lo + 0.021776) < 1e-8)
  assert.equal(nipAt(released + 1).lo, nipAt(pressed).lo)
  assert.equal(nipAt(released + 1).hi, 138)
  assert.equal(nipAt(released + 2).lo, 102.5)
  assert.equal(nipAt(released + 2).y, punch.y)
  assert.equal(nipAt(released + 3).y, punch.park)
  assert.throws(() => nipAt(clear + 0.1), /travel/)
  for (let t = 1; t <= clear; t++) {
    const q = nipAt(t),
      a = nipAt(t - 1)
    const mid = inspectedFrame(branch + t - 0.5)
    assert.equal(mid.closing, (q.k + a.k) / 2)
    assert.equal(mid.pressStroke, t - 0.5)
    if (a.y !== q.y && (t <= touch || t > pressed)) {
      assert.equal(a.lo, 102.5)
      assert.equal(a.hi, 138)
      assert.equal(a.k, q.k)
    }
    if (t >= touch && t <= pressed) {
      const u = (t - touch) / (pressed - touch)
      assert.ok(Math.abs(q.y - (punch.y - 26 * (1 - u * u * (3 - 2 * u)))) < 0.00000051)
      if (t > touch) assert.ok(q.y > a.y && q.y - a.y < 0.24)
      assert.ok(q.hi - q.lo - 2 * punch.r >= 4.95)
      assert.ok(Math.abs(q.lo - a.lo) < 0.106)
      if (t > touch) assert.ok(Math.abs(q.hi - a.hi) < 0.055)
    }
    const r = nipRig(t - 1),
      s = nipRig(t)
    for (const [i, p] of nipRig(t - 0.5).entries())
      for (const j of [0, 1, 2])
        assert.ok(Math.abs(p.center[j] - (r[i].center[j] + s[i].center[j]) / 2) < 1e-9)
  }
})
test('Simulated loss of support must also stop the direct press shortcut', () => {
  const run = prime(course, 'P-222', 'clamped')
  assert.equal(run.phase, 'tripped')
  assert.equal(run.pos, branch + touch - 1)
  assert.equal(run.log.at(-1)?.fault, '底托未承载')
  const v = inspectedFrame(run.pos)
  assert.equal(nipAt(v.pressStroke!).hi, 138)
  assert.equal(v.closing, dock)
  assert.throws(() => virtualInput('B09-Q', course), /unknown/)
})

test('The upper tips alone advance, the clamps stay fixed and the same elastic branch unloads', () => {
  const preload = nipAt(pressed),
    jaws = arm.parts(foldedAt, strokes)
  const air = [6.164419827, 6.155230108, 6.146035267, 6.136835586, 6.127631017]
  for (let t = pressed; t <= peak; t += 0.25) {
    const q = nipAt(t),
      sensor = probeAt(t)
    assert.deepEqual(q, nipAt(2 * peak - t))
    assert.deepEqual(arm.parts(foldedAt, q.k), jaws)
    assert.equal(q.lo, preload.lo)
    assert.ok(Math.abs(1000 * (preload.hi - q.hi) - sensor.um) < 1e-9)
    assert.ok(Math.abs(sensor.upper - 0.06936272 * sensor.um) < 1e-6)
    assert.ok(sensor.lower >= 0 && sensor.lower <= sensor.upper)
    const reading = inspect(sheet, q.k)
    assert.equal(reading.rows.filter((r) => r.gaps.length === 3).length, 4)
    if (Number.isInteger(t)) assert.ok(Math.abs(reading.gap! - air[t - pressed]) < 1e-8)
    assert.equal(reading.pass, false)
  }
  assert.deepEqual(nipAt(released), preload)
  assert.equal(prime(course, '', 'peak').pos, branch + peak)
  assert.throws(() => inspect(sheet, strokes + 4.0001), /interval/)
})
test('Force prediction inhibits the next step independently of simulated sensor acknowledgement', () => {
  for (const [limit, step] of [
    [1, 1],
    [2, 2],
    [2.5, 3],
  ]) {
    const profile = inspectionCourse(sheet, limit)
    const run = advanceRun(initial(), 1e6, virtualInput(), profile)
    assert.equal(run.pos, branch + pressed + step)
    assert.equal(run.phase, 'tripped')
    const entry = run.log.at(-1)!
    assert.equal(entry.result, 'reject')
    assert.ok(entry.probe!.upper <= limit && entry.probe!.next > limit)
    assert.equal(entry.fault, '下一档将超过限力')
    assert.deepEqual(prime(profile, '', 'peak'), run)
    assert.match(logCSV(run, profile), /下一档将超过限力,reject/)
  }
  for (const bad of [NaN, -1, 0, 3.01])
    assert.throws(() => inspectionCourse(sheet, bad), /force limit/)
})

test('Four independent rollers advance while the height gap follows the arch, then retain their angles', () => {
  assert.equal(prime(course, '', 'roll').pos, branch + touch)
  assert.equal(rollAt(touch).feed, 0)
  const end = rollAt(pressed)
  assert.equal(end.feed, 26)
  assert.ok(Math.abs(end.upper + 10.398278) < 0.001 && Math.abs(end.lower - 11.236952) < 0.001)
  assert.ok(Math.abs(end.air - 4.24127) < 0.0001)
  assert.deepEqual(rollAt(clear), end)
  assert.equal(nipRig(touch).filter((p) => p.id.startsWith('nip-ear')).length, 8)
  assert.equal(nipRig(touch).filter((p) => p.id.startsWith('nip-pin')).length, 4)
  assert.equal(nipRig(touch).filter((p) => p.id.startsWith('nip-roller')).length, 4)
  let reopen = false
  for (let i = touch + 1; i <= pressed; i++) {
    const a = rollAt(i - 1),
      b = rollAt(i),
      m = rollAt(i - 0.5)
    for (const k of ['feed', 'upper', 'lower', 'air', 'upperSlip', 'lowerSlip'] as const)
      assert.ok(Math.abs(m[k] - (a[k] + b[k]) / 2) < 1e-9)
    assert.ok(b.lowerSlip >= a.lowerSlip && b.upperSlip >= a.upperSlip && b.air > 0)
    assert.ok(Math.abs(b.lower - a.lower) < 0.16 && Math.abs(b.upper - a.upper) < 0.16)
    const q = nipAt(i),
      prev = nipAt(i - 1)
    if (q.hi - q.lo > prev.hi - prev.lo) reopen = true
  }
  assert.ok(reopen)
})
test('Wheel tracking failures hold the rollers in place before the stationary probe, including fast-forward', () => {
  for (const i of [264, 305, 346]) {
    const s = prime(course, 'P-' + i, 'peak')
    assert.equal(s.pos, branch + i)
    assert.equal(s.phase, 'tripped')
    assert.deepEqual(s.log.at(-1)?.roll, rollAt(i))
    assert.ok(s.log.every((e) => !e.probe))
    assert.equal(advanceRun(s, 1e6, virtualInput(), course).pos, s.pos)
    const csv = logCSV(s, course).trim().split('\r\n')
    const col = csv[0].split(',').indexOf('feed_mm')
    assert.equal(Number(csv.at(-1)!.split(',')[col]), rollAt(i).feed)
  }
})

test('The rolling load bends the same material and reduces air on every fixed line', () => {
  const baseSheet = extendForm(base, blocks, false)
  let applied = 0,
    best = 0
  for (let t = touch; t <= pressed; t++) {
    const i = nipAt(t).k,
      command = rollAt(t)
    const before = inspect(baseSheet, i),
      after = inspect(sheet, i)
    assert.equal(after.rows.length, 4)
    assert.ok(Math.abs((before.gap! - after.gap!) * 1000 - command.reduction) < 1.1e-6)
    best = Math.max(best, command.reduction)
    if (!command.upperForce) {
      assert.equal(command.lowerForce, 0)
      assert.equal(command.reduction, 0)
      assert.deepEqual(sheet.skin(sheet.last + i), baseSheet.skin(baseSheet.last + i))
      continue
    }
    applied++
    assert.ok(command.upperForce <= 0.95 && command.lowerForce > 0 && command.lowerForce <= 0.16)
    assert.ok(command.upperTravel > 0 && command.lowerTravel > 0)
    const air = (r: (typeof before.rows)[number]) => r.gaps.reduce((a, b) => a + b, 0)
    after.rows.forEach((r, j) => {
      assert.deepEqual(
        r.hits.map((h) => h.label),
        [10, 11, 21, 20, 30, 31, 41, 40],
      )
      assert.ok(air(r) < air(before.rows[j]))
    })
  }
  assert.equal(applied, 152)
  assert.ok(best > 14.21 && best < 14.211)
  const peak = prime(course, '', 'loaded')
  assert.equal(peak.pos, branch + touch + 145)
  assert.equal(peak.log.at(-1)?.roll?.reduction, best)
  const index = manifest.findIndex(([id]) => id === 'rollingLoad')
  const bad = blocks[index].slice(0)
  new Int32Array(bad)[5]++
  assert.throws(() => extendForm(base, blocks.with(index, bad)), /rolling seam/)
})

test('An insufficient force budget blocks entry even with valid positive feedback and fast-forward', () => {
  const limited = inspectionCourse(sheet, 0.5)
  const held = prime(limited, '', 'peak')
  assert.equal(held.pos, branch + dock)
  assert.equal(held.phase, 'tripped')
  assert.equal(held.log.at(-1)?.fault, '滚压增力超限')
  assert.deepEqual(held.log.at(-1)?.rollingLimit, { peak: 0.95, limit: 0.5 })
  assert.deepEqual(advanceRun(initial(), 1e6, virtualInput(), limited), held)
  assert.equal(nipAt(held.pos - branch).y, punch.park)
  assert.equal(prime(course, 'P-368', 'peak').phase, 'tripped')
  assert.equal(prime(inspectionCourse(sheet, 0.95), '', 'loaded').pos, branch + touch + 145)
})

import { firstDraw, lastDraw } from '../src/line/closing.ts'
import {
  drawEnd,
  drawCenter,
  drawFrame,
  drawGates,
  dockDraw,
  parkedDraw,
} from '../src/line/draw.ts'
import { withFeeder, feedEnd, weighAt } from '../src/line/feeder.ts'
test('Vacuum fingers engage only after unloading. The existing four clamps track the same sheet', () => {
  assert.equal(drawEnd, 32)
  assert.equal(drawFrame(dockDraw).closing, firstDraw)
  assert.deepEqual(drawCenter(sheet, 0), parkedDraw)
  assert.deepEqual(drawCenter(sheet, 3), drawCenter(sheet, dockDraw))
  assert.deepEqual(arm.parts(foldedAt, strokes), arm.parts(foldedAt, firstDraw))
  assert.deepEqual(sheet.skin(sheet.last + strokes), sheet.skin(sheet.last + firstDraw))
  assert.throws(() => inspect(sheet, firstDraw - 0.5), RangeError)
  assert.throws(() => drawFrame(drawEnd + 0.01), RangeError)
  for (let i = 0; i < drawEnd; i++) {
    const q = inspectedFrame(branch + clear + i + 0.5, true)
    assert.equal(q.pressStroke, clear)
    assert.equal(q.drawStroke, i + 0.5)
    assert.equal(q.closing, firstDraw + Math.max(0, i + 0.5 - dockDraw))
    assert.equal(closingStop(q.closing!).angle, 0)
    const p = inspect(sheet, q.closing!)
    assert.ok(p.gap !== null && !p.pass)
    assert.ok(p.rows.every((r) => r.passes.join() === '1,2,3,4'))
    const a = drawCenter(sheet, i),
      b = drawCenter(sheet, i + 1)
    drawCenter(sheet, i + 0.5).forEach((v, j) => assert.ok(Math.abs(v - (a[j] + b[j]) / 2) < 1e-10))
  }
  const end = inspect(sheet, lastDraw)
  assert.ok(Math.abs(end.gap! - 5.50138312) < 1e-7)
  assert.ok(Math.abs(end.offset - 10.08021754) < 1e-7)
  assert.equal(end.pass, false)
})
test('Traction never skips the caliper, roller return, pressure confirmation or final reject', () => {
  const trial = inspectionCourse(sheet, 3, true)
  const plan = withFeeder(trial)
  const entry = prime(plan, '', 'draw')
  assert.equal(entry.pos, feedEnd + branch + clear)
  const result = advanceRun(entry, 1e6, virtualInput('', plan), plan)
  assert.deepEqual(result, advanceRun(initial(), 1e6, virtualInput('', plan), plan))
  assert.equal(result.phase, 'tripped')
  assert.equal(result.pos, 1585)
  assert.equal(result.log.at(-1)?.result, 'reject')
  assert.match(logCSV(result, plan), /B09-Q,1585,sheet,.*reject,0,10\.080\d+,5\.501/)
  for (const id of ['F-8', 'P-' + clear, ...drawGates.map(([i]) => 'D-' + i)]) {
    const r = advanceRun(prime(plan, id, 'draw'), 1e6, virtualInput(id, plan), plan)
    assert.equal(r.log.at(-1)?.id, id)
    assert.equal(r.log.at(-1)?.result, 'timeout')
    assert.equal(r.phase, 'tripped')
  }
  const double = prime(withFeeder(trial, 2), '', 'draw')
  assert.equal(double.phase, 'tripped')
  assert.equal(double.pos, weighAt)
})

import { changeSide, lastSide } from '../src/line/closing.ts'
import { sideSwitch, sideEnd, sideHeads, sideFrame, sideGates, headYaw } from '../src/line/draw.ts'
test('One continuous sheet, right first, both monitored through the two holds', () => {
  const start = inspect(sheet, lastDraw),
    mid = inspect(sheet, changeSide),
    finish = inspect(sheet, lastSide)
  assert.equal(sideEnd - drawEnd, 64)
  assert.equal(mid.offset, start.offset)
  assert.ok(Math.abs(mid.gap! - start.gap!) < 1e-10)
  assert.equal(mid.right.offset, finish.right.offset)
  assert.equal(mid.left.offset, start.left.offset)
  assert.ok(Math.abs(finish.left.offset - 8.85966618) < 1e-7)
  assert.ok(Math.abs(finish.gap! - 3.803185095) < 1e-7)
  assert.equal(finish.pass, false)
  assert.equal(sideFrame(drawEnd + 1).drawStroke, drawEnd)
  assert.equal(sideFrame(sideSwitch + 1).drawStroke, sideSwitch)
  assert.equal(sideFrame(sideSwitch + 2).drawStroke, sideSwitch)
  assert.equal(sideFrame(sideEnd + 2).closing, lastSide)
  assert.throws(() => sideFrame(sideEnd + 2.1), RangeError)
  const first = sideHeads(sheet, drawEnd),
    last = sideHeads(sheet, sideEnd)
  assert.deepEqual(first[0], drawCenter(sheet, drawEnd))
  for (let u = drawEnd; u <= sideEnd; u += 0.5) {
    const [r, l] = sideHeads(sheet, u)
    assert.equal(r[1], first[0][1])
    assert.equal(l[1], first[0][1])
    if (u <= sideSwitch) l.forEach((v, i) => assert.ok(Math.abs(v - first[1][i]) < 1e-9))
    if (u >= sideSwitch) assert.deepEqual(r, last[0])
    const s = lastDraw + u - drawEnd
    const g = inspect(sheet, s)
    assert.ok(g.gap !== null && !g.pass)
    for (const packet of [g.left, g.right])
      assert.ok(packet.rows.length === 4 && packet.rows.every((c) => c.passes.join() === '1,2,3,4'))
    const [a, b] = headYaw(sheet, u)
    if (u <= sideSwitch) assert.ok(Math.abs(b) < 1e-10)
    if (u >= sideSwitch) assert.ok(Math.abs(a + 0.52139113) < 1e-7)
  }
  const i = manifest.findIndex(([name]) => name === 'alternate')
  const wrong = blocks[i].slice(0)
  new Int32Array(wrong)[4 + 20010 + 1] += 1
  assert.throws(() => extendForm(base, blocks.with(i, wrong)), /side seam/)
})
test('Side holds keep the flip locked even during a shortcut or timeout', () => {
  const plan = withFeeder(inspectionCourse(sheet, 3, 'alternate'))
  const entry = prime(plan, '', 'alternate')
  assert.equal(entry.pos, 1584)
  const complete = advanceRun(initial(), 1e6, virtualInput('', plan), plan)
  assert.deepEqual(advanceRun(entry, 1e6, virtualInput('', plan), plan), complete)
  assert.equal(complete.phase, 'tripped')
  assert.equal(complete.pos, 1651)
  assert.match(logCSV(complete, plan), /B09-Q,1651,sheet,.*reject,0,8\.8596\d+,3\.8031/)
  for (const id of [
    'F-8',
    'P-368',
    'D-4',
    'D-32',
    ...sideGates.map(([k]) => 'S-' + (k - drawEnd)),
  ]) {
    const fault = advanceRun(prime(plan, id, 'alternate'), 1e6, virtualInput(id, plan), plan)
    assert.equal(fault.log.at(-1)?.id, id)
    assert.equal(fault.log.at(-1)?.result, 'timeout')
    assert.equal(fault.phase, 'tripped')
    if (id.startsWith('S-')) {
      const q = inspectedFrame(fault.pos - feedEnd, 'alternate')
      assert.equal(closingStop(q.closing!).angle, 0)
      assert.equal(q.drawStroke, id === 'S-1' ? drawEnd : id === 'S-34' ? sideSwitch : sideEnd)
    }
  }
})
