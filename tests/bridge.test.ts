import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { lineSheet } from '../scripts/lineSheet.ts'
import { bridge, installedWorld, forkFlex } from '../src/line/bridge.ts'
import { checkBridge } from '../src/line/bridgeCheck.ts'
import { decodeGather } from '../src/line/gather.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import {
  sequence as s,
  formAt,
  formLast,
  heldAt,
  clampAt,
  rodClear,
  detachAt,
  gatherAtB,
  foldedAt,
  raisedAt,
  turnedAt,
  landedAt,
  withdrawAt,
  station,
} from '../src/line/preform.ts'
import { checkTransfer, interlocks } from '../src/line/preformCheck.ts'
import { advance, frame, formStart } from '../src/line/cycle.ts'
import { turnaround } from '../src/line/turnover.ts'

const sheet = unpackForm(
  Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
)
const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
const tool = bridge(sheet)

test('The four material grips track the actual front and back skins through all 126 strokes', () => {
  const baseline = turnaround(lineSheet())
  let margin = Infinity
  for (let j = 0; j <= 126; j++) {
    const t = gatherAtB + j,
      original = baseline.nodes[j + 7]
    for (const [i, h] of tool.pose(s[t]).entries()) {
      assert.ok(h.point.distanceTo(original.hands[i].point) < 1e-9)
      for (const n of [0, 1]) assert.ok(h.ends[n].distanceTo(original.hands[i].ends[n]) < 1e-9)
      assert.ok(Math.abs(h.ends[0].distanceTo(h.ends[1]) - 3.672) < 1e-9)
      if (!h.wing) for (const p of h.ends) margin = Math.min(margin, Math.abs(p.x) + 37 - 66)
    }
  }
  assert.ok(margin > 1.23 && margin < 1.24)
  assert.ok(margin - 2 < 0, 'original 35 mm rod runs short')
})
test('The rotary shaft and sheet move together with all four pairs locked through a true half turn', () => {
  const p = tool.parts(raisedAt).filter((p) => p.shape === 'ball')
  for (let i = 0; i <= 20; i++) {
    const t = frame(formStart + raisedAt + i / 20).form!,
      q = formAt(t)
    assert.equal(q.sheetZ, q.axis)
    assert.equal(q.k, sheet.last)
    assert.ok(q.grip && !q.lower && !q.rod && !q.landed)
    const balls = tool
      .parts(t)
      .filter((p) => p.shape === 'ball')
      .map((p) => new Vector3(...installedWorld(p, q).center))
    for (let j = 1; j < 8; j++)
      assert.ok(
        Math.abs(
          balls[j].distanceTo(balls[0]) -
            new Vector3(...p[j].center).distanceTo(new Vector3(...p[0].center)),
        ) < 1e-9,
      )
  }
  assert.equal(formAt(raisedAt + 0.5).angle, Math.PI / 2)
  assert.equal(s[turnedAt].angle, Math.PI)
})
test('Deployment, the loaded turn, rear fork, and empty reset clear the shared line', () => {
  const { summary, poses } = checkBridge(sheet, spline)
  assert.equal(summary.spins, 2)
  assert.equal(summary.parts, 56)
  assert.deepEqual(poses[0].world, poses[formLast].world)
  assert.ok(summary.parked > 2e6 && summary.pairs > 8e6 && summary.radius < 91)
  assert.ok(summary.contacts.every((q) => q.margin > 0.3))
  assert.equal(s[heldAt].axis, station.home)
  assert.equal(s[clampAt].axis, station.close)
  assert.equal(s[rodClear].ballY, -180)
  assert.equal(s[foldedAt].sheetZ, station.gather)
  assert.equal(s[landedAt].receiver, 0)
  assert.ok(s[withdrawAt].paper && s[withdrawAt].landed && !s[withdrawAt].grip)
  assert.ok(!s[withdrawAt + 1].paper)
})
test('Grip before vent, twins before release and rotation clearance are enforced', () => {
  const bad = (t: number, key: string) => () =>
    checkTransfer(s[t - 1], { ...s[t], [key]: false }, t)
  assert.throws(bad(clampAt, 'rod'), /handoff/)
  assert.throws(bad(detachAt, 'grip'), /side grip/)
  assert.throws(bad(landedAt + 1, 'landed'), /receiver lost/)
  assert.throws(() => interlocks({ ...s[landedAt], receiver: 1 }), /landing mismatch/)
  assert.throws(() => interlocks({ ...s[foldedAt], spread: 1 }), /open grip/)
  assert.throws(
    () => checkTransfer(s[raisedAt], { ...s[turnedAt], receiver: 0 }, turnedAt),
    /rotation interlock/,
  )
  for (const k of [
    clampAt,
    rodClear,
    detachAt,
    foldedAt,
    raisedAt,
    turnedAt,
    landedAt,
    withdrawAt,
  ]) {
    const j = formStart + k
    assert.deepEqual(advance(j - 0.05, 2, 9), { time: j, halt: true })
  }
})
test('The rear support screen includes offset torsion, self weight and the paper load', () => {
  const f = forkFlex()
  assert.ok(f.bend > 0.02 && f.total > 0.032 && f.total < 0.0321)
  assert.ok(forkFlex(0).bend > 0 && forkFlex(40).total > f.total)
  assert.ok(forkFlex(30, 65, 2000, 770).total > 3)
  assert.throws(() => forkFlex(-1))
})
