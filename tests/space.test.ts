import test from 'node:test'
import assert from 'node:assert/strict'
import { clearance, pitch, spaceMesh } from '../src/physics/space.ts'
import { loadSpace, loadSpaceSlip, loadCarrier } from '../physics/warp/readReform.ts'
import { classify, station } from '../src/physics/warpLayers.ts'
import { trials } from '../src/physics/warpLaw.ts'
import { fieldAt, history, sourceAt } from '../src/physics/warp.ts'
import { skinGauges, materialLine } from '../src/physics/warpProbe.ts'
import { chordMap } from '../src/physics/plyMap.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { kamiGauge } from '../src/physics/kami.ts'
const flow = loadSpace(),
  slip = loadSpaceSlip()
const lab = spaceMesh(flow)
const stages = history(trials[1], flow, 'full', slip)
function near(a: number, b: number, e = 1e-9) {
  assert.ok(Math.abs(a - b) < e, a + ' vs ' + b)
}

test('constant topology, exact joins and replay of the CCD paths', () => {
  assert.throws(() => spaceMesh(loadCarrier()))
  assert.throws(() => warpMesh(flow, true))
  assert.equal(lab.start.count, 104860)
  assert.equal(lab.start.faces.length, 209716 * 3)
  assert.equal(lab.refined().faces, lab.start.faces)
  for (const [k, i] of [
    [0, 0],
    [48, 48],
    [72, 24],
    [96, 48],
    [168, 72],
    [240, 144],
    [264, 168],
    [324, 228],
    [384, 168],
    [408, 144],
  ]) {
    assert.deepEqual(lab.frame(k).positions, lab.initial(i))
  }
  assert.deepEqual(lab.turn(0), lab.initial(144))
  assert.throws(() => lab.frame(469))
  for (const k of [0, 48, 96, 168, 239, 240, 262, 264, 308, 324, 384, 407, 408, 409, 455, 468]) {
    const s = stages[k],
      map = fieldAt(s)
    const { positions } = lab.frame(k)
    for (let i = 0; i < lab.start.count; i += 83) {
      const q = lab.start.rows[i]
      const v = map(sourceAt(s, q, true))
      near(v.x, positions[3 * i], 5e-6)
      near(v.y, positions[3 * i + 1], 5e-6)
      near(v.z, positions[3 * i + 2], 5e-6)
    }
  }
})
test('closed bow has a real normal gap, rejected arc intersects at identical pitch', () => {
  for (const reject of [true, false]) {
    const { gap, angle, arc } = clearance(reject)
    near(gap, reject ? -0.0064880258 : 0.0039901191)
    near(arc.joint[0], pitch * 3.5)
    const [d, y] = arc.curve(angle * arc.r, -kamiGauge / 2)
    near(Math.hypot(d - pitch, y - arc.joint[1]) - pitch / 2 - kamiGauge / 2, gap)
  }
})
test('follow fixed skin fibres through petal, precrease and beak', () => {
  const lines = skinGauges(stages[408])
  for (const [i, g] of lines.entries()) {
    const length = Math.hypot(g.dx, g.dy)
    near(length, (pitch * Math.PI) / 2)
    near(materialLine(stages[0], g).total, length)
    for (const k of [48, 96, 408])
      near(materialLine(stages[k], g, true, 1024).total / length, 1 + 0.6 * (i - 1), 1e-6)
    near(materialLine(stages[468], g, true, 1024).total, [0.0891133, 0.1848374, 0.2806877][i], 2e-6)
  }
  near(materialLine(stages[324], 5, true, 8192).peak, 1.09426743, 1e-7)
})
test('all precrease frames and final station preserve original material sectors', () => {
  assert.ok(slip.bound < 0.85 && slip.maxShift < 0.42)
  for (const k of [...Array.from({ length: 61 }, (_, i) => 264 + i), 468]) {
    const end = k === 468
    const rays = station(lab, end, end ? 0 : k - 264)
    const d = classify(rays, stages[k], true)
    assert.equal(d.length, end ? 121 : 101)
    assert.ok(
      d.every((q) => q.match && q.gap > (end ? 0.0489 : 0.0465)),
      String(k),
    )
  }
})
test('a 1 mm lower-bound failure survives at the terminal pose', () => {
  const grid = chordMap(stages[468], true)
  assert.equal(grid.count, 209418)
  assert.equal(grid.over, 445)
  near(grid.worst.distance, 1.04198175425)
})
test('the widened outer rim extends only the pinned slip boundary', () => {
  for (const p of lab.start.rows.slice(104860 / 2 - 245, 104860 / 2)) {
    const q = flow.slip.materialAt(p, 1)
    near(q.x, p.x)
    near(q.y, p.y)
    const v = flow.slip.trace(p, 1)
    near(v.x, p.x)
    near(v.y, p.y)
    assert.throws(() => flow.slip.trace({ x: p.x * 1.00001, y: p.y * 1.00001 }, 1))
  }
})

import { trackRoot } from '../src/physics/balance.ts'
const adjusted = loadSpace(true)
const adjustedSlip = loadSpaceSlip(true)
const refined = history(trials[1], adjusted, 'full', adjustedSlip)
test('the last adjustments preserve the precrease and the first half of the tuck', () => {
  const mesh = spaceMesh(adjusted)
  for (const k of [0, 30]) assert.deepEqual(mesh.turn(k), lab.turn(k))
  assert.notDeepEqual(mesh.turn(60), lab.turn(60))
  assert.ok(adjustedSlip.bound < 0.863 && adjustedSlip.maxShift < 0.425)
  for (const frame of [408, 438])
    assert.deepEqual(trackRoot(refined[frame]), trackRoot(stages[frame]))
})
test('sixteen sectors survive a dense terminal scan with and without shear', () => {
  const rays = station(spaceMesh(adjusted), true, 0, 'dense')
  assert.equal(rays.length, 1681)
  for (const stock of [null, ...trials]) {
    const pose = history(stock ?? trials[0], adjusted, 'full', adjustedSlip)[468]
    const labels = classify(rays, pose, !!stock)
    assert.ok(labels.every((r) => r.match && r.gap > 0.0504))
  }
})
test('one-millimetre checks pass while the local strain witnesses still fail', () => {
  for (const i of [456, 462, 468]) {
    const map = chordMap(refined[i], true)
    assert.equal(map.over, 0)
    assert.equal(map.count, 209418)
    assert.ok(chordMap(stages[i], true).over > 0)
  }
  const { pull, crush } = trackRoot(refined[468])
  near(pull, 2.8806, 1e-4)
  near(crush, 20.0365, 1e-4)
})

import sector from '../src/physics/sector.json' with { type: 'json' }
import { probeStretch } from '../src/physics/balance.ts'
const sliding = loadSpaceSlip(true, true)
const eased = history(trials[1], adjusted, 'full', sliding)
test('the new label chart still assigns all sixteen sectors to the terminal packet', () => {
  assert.ok(sliding.bound < 0.606 && sliding.maxShift < 0.486)
  assert.throws(() => loadSpaceSlip(false, true), /balanced shape/)
  const rays = station(spaceMesh(adjusted), true, 0, 'dense')
  for (const t of [null, ...trials]) {
    const pose = history(t ?? trials[0], adjusted, 'full', sliding)[468]
    assert.ok(classify(rays, pose, !!t).every((r) => r.match && r.gap > 0.0504))
  }
  for (const k of [408, 413, 418]) assert.deepEqual(trackRoot(eased[k]), trackRoot(refined[k]))
  for (const k of [441, 462, 468]) assert.equal(chordMap(eased[k], true).over, 0)
})
test('root pull falls below two percent but a distant cut edge and severe compression still fail', () => {
  const end = trackRoot(eased[468], true)
  near(end.pull, 1.897269, 0.00001)
  near(end.crush, 16.875675, 0.00001)
  for (const [j, stages] of [refined, eased].entries()) {
    assert.equal(sector[j].length, 61)
    for (const r of sector[j]) {
      const at = probeStretch(stages[r.frame])
      near(at(r.short[0], r.short[1]).low, r.low, 1e-8)
      near(at(r.long[0], r.long[1]).high, r.high, 1e-8)
    }
  }
  assert.deepEqual(
    sector.map((rows) => rows.reduce((n, r) => n + r.above, 0)),
    [64351, 59301],
  )
  assert.deepEqual(
    sector.map((rows) => rows.reduce((n, r) => n + r.below, 0)),
    [3444412, 3016864],
  )
  assert.ok(sector[1][60].high > 1.042 && sector[1][60].long[0] > 61)
})
