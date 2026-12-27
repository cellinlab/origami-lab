import { machine } from '../src/line/machine.ts'
import { takeStart, takeReady, takeLift, takeEnd, cradle } from '../src/line/preform.ts'
import { takeRig, carried } from '../src/line/take.ts'
import { probeForce } from '../src/line/probe.ts'
import { support, survey } from '../src/line/transit.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { lineSheet } from '../scripts/lineSheet.ts'
import { bridge, installedWorld, forkFlex, frontGuide, frontRod } from '../src/line/bridge.ts'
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
  lockAt,
  splitAt,
  arriveAt,
  surveyAt,
  unloadAt,
  rejoinAt,
  retract,
  wingsOut,
  backSeal,
  clearedAt,
  backLift,
  backInsert,
  backExchange,
  backHold,
  crestAt,
  edgeSeal,
  edgeStop,
  edgeHome,
  edgeClear,
  followAt,
  backReturn,
  reseatAt,
  station,
} from '../src/line/preform.ts'
import { checkTransfer, interlocks } from '../src/line/preformCheck.ts'
import { advance, frame, formStart, d, head } from '../src/line/cycle.ts'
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
      if (!h.wing)
        for (const p of h.ends) margin = Math.min(margin, Math.abs(p.x) + frontRod - frontGuide - 4)
    }
  }
  assert.ok(margin > 2.73 && margin < 2.74)
  assert.ok(margin - 3.5 < 0, 'original 35 mm rod and guide location run short')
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
  assert.ok(summary.entry.extended < -6 && summary.entry.budget > 3.86)
  assert.equal(summary.spins, 2)
  assert.equal(summary.parts, 61)
  const home = poses[0].world,
    returned = poses[formLast].world
  assert.deepEqual(
    home.filter((p) => p.group !== 'tongue'),
    returned.filter((p) => p.group !== 'tongue'),
  )
  assert.equal(returned.find((p) => p.id === 'A04-tongue-post')!.center[1], 136)
  assert.ok(summary.parked > 2e6 && summary.pairs > 8e6 && summary.radius < 91)
  assert.ok(summary.contacts.every((q) => q.margin > 0.3))
  assert.equal(s[heldAt].axis, station.home)
  assert.equal(s[clampAt].axis, station.close)
  assert.equal(s[rodClear].ballY, -180)
  assert.equal(s[foldedAt].sheetZ, station.gather)
  assert.equal(s[landedAt].receiver, 0)
  assert.ok(s[withdrawAt].paper && s[withdrawAt].landed && !s[withdrawAt].grip)
  assert.ok(s[withdrawAt + 1].paper && s[withdrawAt + 1].front)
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
  assert.ok(f.bend > 0.02 && f.total > 0.0383 && f.total < 0.0384)
  assert.ok(forkFlex(0).bend > 0 && forkFlex(40).total > f.total)
  assert.ok(forkFlex(30, 65, 2000, 770).total > 3)
  assert.throws(() => forkFlex(-1))
})

test('A single 72 micron sheet survives the reverse pickup, dwell and return without resetting the side clamps', () => {
  const full = unpackForm(
    ...(['preform', 'reverse', 'curl'].map(
      (name) => Uint8Array.from(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer,
    ) as [ArrayBuffer, ArrayBuffer, ArrayBuffer]),
  )
  const seed = full.skin(full.last)
  const held = tool.pose(s[landedAt]).filter((h) => !h.wing)
  const n = 225,
    count = n * n
  const mid = (v: Float64Array, i: number) => (v[3 * i + 2] + v[3 * (i + count) + 2]) / 2
  for (let i = wingsOut; i <= reseatAt; i++) {
    const q = s[i]
    const v = full.skin(q.k, q.reverseK, q.curlK)
    assert.ok(q.grip && q.paper && q.landed && !(q.tip && q.front))
    assert.deepEqual(
      tool.pose(q).filter((h) => !h.wing),
      held,
    )
    for (const j of [0, n - 1, n * (n - 1), 60 * n + 221, 221 * n + 60])
      for (const side of [j, j + count])
        assert.deepEqual(v.slice(3 * side, 3 * side + 3), seed.slice(3 * side, 3 * side + 3))
    assert.ok(Math.abs(mid(seed, count - 1) - mid(v, count - 1) - q.tipRise) < 1e-9)
  }
  assert.throws(() => full.skin(full.last, 19, 1))
  assert.throws(() => full.skin(full.last, 20, 124))
  assert.ok(s[backHold].tipRise > 8.91 && s[backHold].tipRise < 8.92)
  assert.ok(!s[backHold].tip && s[backHold].rod)
  assert.equal(s[reseatAt].reverseK, 0)
  assert.ok(s[reseatAt].front)
  assert.throws(() => full.skin(full.last - 1, 1))
  assert.throws(() => full.skin(full.last, 21))
})
test('B10 limits the tool inclination and traces the same material back before allowing the head to approach', () => {
  const data = ['preform', 'reverse', 'curl'].map(
    (name) => Uint8Array.from(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer,
  )
  const full = unpackForm(data[0], data[1], data[2])
  const pose = (i: number) => {
    const q = s[i]
    const v = full.skin(q.k, q.reverseK, q.curlK)
    // A flipped sheet, second skin. q.ballZ is absolute.
    const index = 3 * (225 ** 2 + 207 * 226)
    return new Vector3(-v[index], v[index + 1] - q.ballY, q.sheetZ - v[index + 2] - q.ballZ)
  }
  let last = pose(backHold)
  const start = full.skin(full.last, 20)
  for (let i = backHold; i <= followAt; i++) {
    const q = s[i],
      mirror = s[backHold + followAt - i]
    const d = Math.min(i - backHold, followAt - i)
    assert.equal(q.curlK, d - Math.max(0, Math.min(6, d - 81)))
    assert.ok(q.rod && !q.tip && q.grip && q.landed && q.y === -95)
    assert.equal(q.ballY, mirror.ballY)
    assert.ok(Math.abs(q.ballZ - mirror.ballZ) < 1e-10)
    const r = pose(i)
    assert.ok(Math.abs(r.length() - 3.2) < 1e-9)
    assert.ok(r.z >= 1.6 && q.tilt <= 60)
    // Norm of the linearly interpolated relative vector is smallest at
    // the midpoint for equal-length endpoints.
    assert.ok(last.add(r).length() / 2 > 3.18)
    last = r
    const v = full.skin(q.k, q.reverseK, q.curlK)
    if (q.curlK <= 81)
      for (const j of [144, 145]) assert.equal(v[3 * j * 226 + 2], start[3 * j * 226 + 2])
  }
  assert.ok(s[crestAt].tipRise > 29.72 && s[crestAt].tilt > 59)
  assert.ok(Math.abs(s[followAt].tipRise - s[backHold].tipRise) < 1e-10)
  assert.throws(
    () => checkTransfer(s[crestAt - 1], { ...s[crestAt], tip: true }, crestAt),
    /probe stroke/,
  )
  assert.throws(() => interlocks({ ...s[crestAt], tilt: 60.1 }), /unsupported/)
})
test('The two cups close on the same material while the leg clamps and rod stay engaged', () => {
  const [a, b, c] = ['preform', 'reverse', 'curl'].map(
    (name) => Uint8Array.from(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer,
  )
  const full = unpackForm(a, b, c)
  for (let i = edgeSeal; i <= edgeHome; i++) {
    const q = s[i]
    assert.ok(q.sides && q.rod && q.grip && !q.front && q.landed && !q.tip)
    assert.equal(q.sx, s[edgeHome + edgeSeal - i].sx)
    assert.ok(q.cupAngle <= 45)
    const v = full.skin(q.k, q.reverseK, q.curlK)
    for (const side of [-1, 1]) {
      const index = (m: number, n: number) => 3 * (side > 0 ? m + n * 225 : n + m * 225)
      const j = index(154, 216)
      assert.ok(Math.abs(-v[j] - side * q.sx) < 1e-7)
      assert.ok(Math.abs(v[j + 1] - q.sy) < 1e-7)
      assert.ok(Math.abs(q.sheetZ - v[j + 2] - q.sz - 1.35) < 1e-7)
      const at = index(112, 224)
      const midX = -(v[at] + v[at + 3 * 225 ** 2]) / 2
      assert.ok(Math.abs(midX - side * q.edgeX) < 1e-7)
    }
  }
  const closed = s[edgeStop]
  assert.ok(closed.cupAngle > 44.8)
  assert.ok(Math.abs(s[edgeSeal].edgeX - closed.edgeX - 1.05) < 0.001)
  assert.throws(
    () => checkTransfer(s[edgeStop - 1], { ...closed, sx: closed.sx + 0.01 }, edgeStop),
    /edge registration/,
  )
  assert.throws(
    () => checkTransfer(s[edgeSeal - 1], { ...s[edgeSeal], sides: false }, edgeSeal),
    /edge vacuum/,
  )
  assert.throws(() => interlocks({ ...closed, cupAngle: 45.01 }), /unsupported edge/)
})
test('Reverse handoffs fail closed on residual vacuum, early withdrawal, lost probe contact and an extended front seat', () => {
  const fail = (i: number, bad: Partial<(typeof s)[number]>) => () =>
    checkTransfer(s[i - 1], { ...s[i], ...bad }, i)
  assert.throws(fail(backSeal - 1, { front: true }), /residual/)
  assert.throws(fail(clearedAt, { tip: false }), /piston/)
  assert.throws(fail(backLift, { grip: false }), /side grip/)
  assert.throws(fail(backExchange, { rod: false }), /probe lost/)
  assert.throws(fail(backReturn, { tip: false }), /vacuum lost/)
  assert.throws(fail(reseatAt, { front: false }), /front vacuum lost/)
  assert.throws(() => interlocks({ ...s[backSeal], front: true }), /conflicting/)
  assert.throws(() => interlocks({ ...s[backInsert], drop: 0 }), /unsupported/)
  assert.throws(() => interlocks({ ...s[backHold], rod: false }), /unsupported/)
  const front = (t: number) => tool.parts(t).find((p) => p.id === 'socket-cup')!
  const height = (t: number) => front(t).center[2] + 4
  assert.ok(Math.abs(height(backSeal) - height(backInsert) - 10) < 1e-8)
  const b = s[backInsert]
  assert.ok(
    b.ballZ < height(backSeal) &&
      b.ballZ > height(backSeal) - 8 &&
      Math.abs(b.ballY - front(backSeal).center[1]) < 4,
  )
  for (const i of [
    backSeal - 1,
    backSeal,
    clearedAt,
    backLift,
    backInsert,
    backExchange,
    crestAt,
    edgeSeal,
    edgeStop,
    edgeHome,
    edgeClear,
    followAt,
    backReturn,
    reseatAt,
  ]) {
    const j = i + formStart
    assert.deepEqual(advance(j - 0.05, 3, 9), { time: j, halt: true })
  }
})

test('Failure injection keeps only acknowledged vacuum and probe states in the cutaway and panel', () => {
  const stopped = (i: number) => formAt(i, s[i].gate)
  assert.ok(!stopped(landedAt).landed && stopped(landedAt).grip)
  assert.ok(stopped(backSeal - 1).front && !stopped(backSeal - 1).tip)
  assert.ok(!stopped(backSeal).tip)
  assert.ok(stopped(backExchange).tip && !stopped(backExchange).rod)
  assert.ok(stopped(backExchange + 1).tip && stopped(backExchange + 1).rod)
  assert.ok(!stopped(backReturn).tip && stopped(backReturn).rod)
  assert.ok(!stopped(reseatAt).front)
  assert.ok(!stopped(edgeSeal).sides && stopped(edgeSeal).rod)
  assert.ok(stopped(edgeHome + 1).sides && stopped(edgeHome + 1).grip)
  assert.ok(!formAt(edgeSeal - 0.1).sides && formAt(edgeSeal).sides)
  assert.ok(s[backExchange].rod && s[backReturn].tip)
})

test('B11 translates the two loaded seats, with the same end net and the rear beam stationary', () => {
  const original = sheet.skin(s[withdrawAt].k)
  for (let j = 0; j <= 40; j++) {
    const tick = frame(formStart + splitAt + j / 40)
    const q = formAt(tick.form!)
    const parts = tool.parts(tick.form!)
    assert.ok(q.front && q.landed && q.paper && !q.grip)
    assert.strictEqual(sheet.skin(q.k, q.reverseK), original)
    assert.equal(q.axis, station.clear)
    assert.equal(q.tongue, 1)
    assert.equal(q.split, retract)
    assert.ok(Math.abs(q.cart - tick.tray) < 1e-8)
    const find = (name: string) => parts.find((p) => p.id === name)!
    for (const cup of ['socket-cup', 'catch-cup']) assert.equal(find(cup).center[0], q.cart)
    assert.equal(find('fork-pilot').center[0], 30)
    for (const i of [0, 1]) {
      const shoe = find('fork-sole' + i)
      assert.equal(shoe.center[2] - shoe.size[2] / 2, d.deck)
    }
  }
  assert.equal(s[arriveAt].cart, d.pitch)
  assert.ok(
    s.slice(arriveAt, unloadAt + 1).every((q) => q.cart === d.pitch && q.paper && q.shoe === 1),
  )
  assert.ok(!s[unloadAt + 1].paper)
  assert.equal(s[rejoinAt].cart, 0)
  const tip = head(frame(formStart + surveyAt), 2)
  assert.deepEqual(tip, { x: 280, y: -32, z: 128 })
  const margin = survey(original, tip.z)
  assert.ok(margin.gap > 2.37 && margin.parked > 9.64)
  assert.throws(() => survey(original, tip.z - 3), /probe into/)
})
test('B11 aborts on moving too soon, changing the sheet, and obstructed return', () => {
  const bad = (t: number, change: Partial<(typeof s)[number]>) => () => {
    const q = { ...s[t], ...change }
    interlocks(q)
    checkTransfer(s[t - 1], q, t)
  }
  assert.throws(bad(lockAt, { shoe: 0 }), /unlocked/)
  assert.throws(bad(splitAt, { tongue: 0 }), /uncaptured/)
  assert.throws(bad(arriveAt, { split: 15 }), /blocked/)
  assert.throws(bad(arriveAt, { front: false }), /vacuum/)
  assert.throws(bad(arriveAt, { axis: station.home }), /uncaptured/)
  assert.throws(bad(surveyAt, { cz: 125 }), /C probe/)
  assert.throws(bad(surveyAt, { paper: false }))
  assert.throws(bad(rejoinAt, { shoe: 0 }), /unlocked/)
  assert.ok(support().pass && support().need > 5.67 && support().need < 5.68)
  assert.ok(!support(5).pass && !support(8, 1).pass && !support(8, 2.5, 0.001).pass)
  assert.throws(() => support(8, 0))
})

test('B10 contact force follows the reverse leaf and stays compressive', () => {
  const end = probeForce(1, s[crestAt].tilt)
  assert.ok(end.normal < 2 && end.normal > 1.98)
  assert.ok(Math.abs(Math.hypot(end.lateral, 1) - end.normal) < 1e-12)
  assert.ok(end.lateral > 6 * probeForce(1, s[backHold].tilt).lateral)
  assert.throws(() => probeForce(-1, 0))
  assert.throws(() => probeForce(1, 60.01))
})

test('C12 uses both B10 material faces continuously through lift, pull and empty return', () => {
  const before = tool
    .parts(landedAt)
    .filter((p) => p.shape === 'ball')
    .map((p) => new Vector3(...installedWorld(p, s[landedAt]).center))
  assert.equal(before.length, 8)
  for (let i = 0; i <= 100; i++) {
    const time = unloadAt + ((formLast - unloadAt) * i) / 100
    const pose = formAt(time)
    assert.ok(pose.takeHold && pose.k === sheet.last && !pose.curlK && !pose.reverseK)
    const points = takeRig(tool, pose).filter((p) => p.shape === 'ball')
    assert.equal(points.length, 8)
    const shift = new Vector3(...carried(pose)).sub(new Vector3(0, 0, station.land))
    for (const [j, p] of points.entries())
      assert.ok(new Vector3(...p.center).sub(shift).distanceTo(before[j]) < 1e-8)
    if (time >= takeEnd) assert.deepEqual(carried(pose), [d.pitch, -250, 170])
    if (time >= takeLift) assert.equal(pose.takeZ, cradle.clearance)
  }
  assert.ok(s[takeReady].takeGap === 1 && !s[takeReady].takeOut)
  assert.equal(s[takeStart].cy, 105)
  assert.equal(s[takeEnd].cart, d.pitch)
  assert.equal(s[formLast].cart, 0)
})

test('C12 interlocks block premature vent, short lift, early withdrawal and unconfirmed clearance', () => {
  const bad = (i: number, patch: Partial<(typeof s)[number]>) => () =>
    checkTransfer(s[i - 1], { ...s[i], ...patch }, i)
  assert.throws(bad(unloadAt, { front: false }), /vacuum/)
  assert.throws(bad(unloadAt + 1, { takeHold: false }), /C12/)
  assert.throws(bad(takeLift, { takeZ: 20 }), /C12/)
  assert.throws(bad(takeLift, { takeY: -80 }), /C12/)
  assert.throws(bad(takeEnd, { cart: 0 }), /dock/)
  assert.throws(() => interlocks({ ...s[takeLift], cy: 0 }), /C12/)
  const fail = (i: number) => formAt(i, s[i].gate)
  assert.ok(fail(unloadAt).landed && fail(unloadAt).front && !fail(unloadAt).takeHold)
  assert.ok(fail(unloadAt + 1).takeHold && fail(unloadAt + 1).front && fail(unloadAt + 1).landed)
  assert.ok(fail(takeEnd).takeHold)
  for (let i = takeStart; i <= takeEnd + 1; i++) {
    const at = formStart + i
    assert.deepEqual(advance(at - 0.05, 3, 9), { time: at, halt: true })
  }
})

test('Leaving the C probe centred puts paper inside the mounting plate at the top of the lift', () => {
  const v = sheet.skin(sheet.last)
  const pose = frame(formStart + takeLift)
  const [x, y, z] = carried(s[takeLift])
  function intrusion(row: number) {
    const plate = machine({ ...pose, y: row }).find((p) => p.id === 'tool2-shoe')!
    assert.equal(plate.shape, 'box')
    let count = 0,
      depth = 0
    for (let i = 0; i < v.length; i += 3) {
      const at = [x - v[i], y + v[i + 1], z - v[i + 2]]
      const margin = Math.min(
        ...at.map((c, k) => plate.size[k] / 2 - Math.abs(c - plate.center[k])),
      )
      if (margin > 0) count++
      depth = Math.max(depth, margin)
    }
    return { count, depth }
  }
  const blocked = intrusion(0)
  assert.equal(blocked.count, 422)
  assert.ok(blocked.depth > 2.35)
  assert.deepEqual(intrusion(pose.y), { count: 0, depth: 0 })
})
