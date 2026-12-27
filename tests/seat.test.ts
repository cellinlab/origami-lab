import assert from 'node:assert/strict'
import test from 'node:test'
import { loadFlow } from '../physics/warp/readReform.ts'
import { bow, materialShift, width } from '../src/physics/seat.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { history, fieldAt, sourceAt } from '../src/physics/warp.ts'
import { h, trials } from '../src/physics/warpLaw.ts'
import { classify, station, sectionFrame, requiredShift } from '../src/physics/warpLayers.ts'
import { materialLine, middleChord } from '../src/physics/warpProbe.ts'
const flow = loadFlow()
const mesh = warpMesh(flow, true)
const limited = history(trials[1], flow, 'limited')
const full = history(trials[1], flow, 'full')
const close = (a: number, b: number, e = 1e-10) => assert(Math.abs(a - b) < e, `${a} vs ${b}`)

test('the cap preserves its developed length, thickness and tangent through closure', () => {
  assert.throws(() => bow(85))
  for (let i = 0; i <= 24; i++) {
    const { curve, L, M, N } = bow(i)
    const cuts = [0, L, M, N, width]
    for (let j = 1; j < cuts.length; j++) {
      const u = (cuts[j - 1] + cuts[j]) / 2
      const p = curve(u, h),
        q = curve(u, -h),
        a = curve(u + 1e-6, 0),
        b = curve(u - 1e-6, 0)
      close(Math.hypot(p[0] - q[0], p[1] - q[1]), 0.072)
      close(Math.hypot(a[0] - b[0], a[1] - b[1]) / 2e-6, 1, 1e-8)
    }
    for (const y of [width, -width])
      for (const z of [-h, h]) {
        const map = bow(i).at
        const a = map({ x: 20, y, z }),
          b = map({ x: 20, y: y + Math.sign(y) * 1e-7, z })
        close(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), 1e-7, 1e-12)
      }
  }
  close(bow(24).joint[0], 0.294)
  close(bow(24).joint[1], 0.09911853946)
  for (const k of [96, 240, 408, 468]) {
    assert(!limited[k].seat)
    const a = mesh.frame(k),
      b = warpMesh(flow).frame(k)
    assert.deepEqual(a.positions, b.positions)
    assert.deepEqual(a.faces, b.faces)
  }
})

test('the same material can be traced forward and back across both skins and all control knots', () => {
  for (const mode of ['limited', 'full'] as const)
    for (let k = 0; k <= 84; k++) {
      const motion = materialShift(mode, k)
      for (const r of [3, 4, 12.7, 19.8, 22.1, 45, 59.9, 60, 63])
        for (const angle of [-1, -0.75, -0.12, 0, 0.35, 0.61, 1]) {
          const p = {
            x: r * Math.cos((angle * Math.PI) / 4),
            y: r * Math.sin((angle * Math.PI) / 4),
            z: h,
          }
          const q = motion.label(p)
          const u = motion.trace(q)
          if (r <= 4 || r >= 60) close(Math.hypot(q.x - p.x, q.y - p.y), 0)
          if (angle === 0 || Math.abs(angle) === 1) close(q.y, angle * q.x)
          close(u.x, p.x)
          close(u.y, p.y)
          close(u.z, p.z)
        }
    }
  for (const stages of [limited, full])
    for (let k = 241; k < 408; k += 3) {
      const s = stages[k],
        map = fieldAt(s),
        op = bow(Math.min(k - 240, 408 - k))
      for (const z of [-h, 0, h])
        for (const y of [-12, -8.3, -0.427, 0, 0.126, 4, 11]) {
          const p = { x: 19.5, y, z }
          const a = map(sourceAt(s, p, true)),
            b = op.at(p)
          close(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), 0)
        }
    }
})

test('real mesh intersections follow the turning plane through 61 knots, keeping failed labels visible', () => {
  const states = trials.map((t) => history(t, flow, 'limited'))
  const control = trials.map((t) => history(t, flow, 'full'))
  const plain = station(warpMesh(flow), false)
  assert.equal(plain.filter((v) => v.hits.length === 16).length, 94)
  assert.equal(
    classify(plain, history(trials[1], flow)[264], true).filter((v) => v.match).length,
    81,
  )
  for (let k = 0; k <= 60; k++) {
    const lines = station(mesh, false, k)
    const op = bow(24 + k)
    const { global } = sectionFrame(k)
    for (const { a, hits } of lines) {
      assert.equal(hits.length, 16)
      for (const { source, depth } of hits) {
        const [x, y, z] = global(a, 0, depth)
        const p = op.at(source)
        assert(Math.hypot(p.x - x, p.y - y, p.z - z) < 0.000091)
      }
    }
    for (const [j, stages] of [...states, states[0]].entries()) {
      const rows = classify(lines, stages[264 + k], j < 3)
      const all = classify(lines, (control[j] ?? control[0])[264 + k], j < 3)
      assert(
        rows.every(
          (v) =>
            v.valid && v.gap > 0.01199 && v.required !== null && (!v.match || v.required < 0.02),
        ),
      )
      assert(all.every((v) => v.match))
      const count = rows.filter((v) => v.match).length
      assert(count >= 89)
      if (k === 0 || k === 60) assert.equal(count, 90 + Number(j === 3) - Number(k === 60))
      if (!k && j === 1) {
        close(rows[0].required!, 0.043587372945)
        assert.equal(rows[0].order, '41227785')
        assert.equal(rows.filter((v) => v.required! > 0.02).length, 11)
      }
    }
    assert.deepEqual(
      classify(lines, limited[264 + k], true),
      classify(lines, limited[384 - k], true),
    )
  }
  assert.throws(() => classify(plain, limited[265], true))
  assert.equal(requiredShift({ x: 10, y: 1, z: 0 }, 4), Infinity)
  const end = classify(station(mesh, true), limited[468], true)
  assert(end.every((v) => v.match && v.pre === 0))
  assert.deepEqual(sectionFrame(end[0].pre).global(1, 2, 3), [1, 2, 3])
})

test('resolving the short arc protects four sampled lines but cannot clear the final tuck', () => {
  for (const l of [5, 1, 'rim', 'cross'] as const) {
    for (const s of limited.slice(240, 325)) assert(materialLine(s, l, true, 512).peak < 1.02)
    assert(materialLine(limited[324], l, true, 8192).peak < 1.02)
  }
  const peak = materialLine(limited[324], 5, true, 8192).peak
  close(peak, 1.019144035, 1e-7)
  assert(peak > materialLine(limited[324], 5, true, 128).peak + 0.004)
  assert(materialLine(full[324], 1, true, 8192).peak > 1.075)
  assert(middleChord(limited[468], 'cross').distance > 1.0926)
})
