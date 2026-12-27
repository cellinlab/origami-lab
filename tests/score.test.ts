import test from 'node:test'
import assert from 'node:assert/strict'
import {
  guides,
  stages,
  fragments,
  totalLength,
  section,
  contactBounds,
  margin,
  stylus as tool,
  contactZ,
} from '../src/line/score.ts'
import { draws, path, frame, advance } from '../src/line/cycle.ts'
import { checkPress } from '../src/line/check.ts'
import { occlusion } from '../scripts/score.ts'

test('Original material edges join once and clip to the padded 150 mm square', () => {
  assert.deepEqual(
    stages.map((_, i) => guides.filter((g) => g.stage === i).length),
    [4, 8, 4, 16, 16, 8],
  )
  assert.ok(Math.abs(totalLength - 2631.905243) < 1e-5)
  const raw = fragments.reduce((n, { a, b }) => n + a.distanceTo(b), 0)
  assert.ok(Math.abs(raw - guides.reduce((n, { a, b }) => n + a.distanceTo(b), 0)) < 1e-6)
  for (const edge of fragments) {
    const matches = guides.filter(
      ({ stage, a, b }) =>
        stage === edge.stage &&
        [edge.a, edge.b].every(
          (p) => Math.abs(p.distanceTo(a) + p.distanceTo(b) - a.distanceTo(b)) < 1e-7,
        ),
    )
    assert.equal(matches.length, 1)
  }
  for (const { a, b, start, end, length } of guides) {
    assert.ok(length > 1.55)
    for (const p of [start, end]) {
      assert.ok(margin(p) >= tool.border - 1e-8 && margin(p) > tool.footprint)
      assert.ok(Math.min(p.distanceTo(a), p.distanceTo(b)) >= tool.inset - 1e-8)
      assert.ok(Math.abs(a.distanceTo(p) + b.distanceTo(p) - a.distanceTo(b)) < 1e-7)
    }
  }
})
test('An overhead pen would strike two other layers before the B reverse guide', () => {
  const sample = occlusion()
  assert.equal(sample.stroke, 15)
  assert.equal(sample.hits.length, 12)
  assert.ok(Math.abs(sample.hits[4] - sample.probe[2]) < 1e-8)
  assert.ok(Math.abs(sample.cover - 12.17589) < 1e-5)
})
test('All pressure phases are distinct, no indexing under load and transfer gate cannot be skipped', () => {
  assert.equal(draws.length, guides.length)
  for (const [i, k] of draws.entries()) {
    const group = path.slice(k - 3, k + 3)
    assert.ok(group.every((q) => q.score?.index === i && q.jaw === tool.jaw))
    assert.deepEqual(
      group.map((q) => q.score?.phase),
      ['travel', 'touch', 'load', 'draw', 'release', 'lift'],
    )
    assert.deepEqual(
      group.map((q) => q.z),
      [tool.hover, tool.gauge, contactZ, contactZ, tool.gauge, tool.hover],
    )
    const mid = frame(k - 0.5),
      { start, end } = guides[i]
    assert.ok(Math.hypot(mid.x - (start.x + end.x) / 2, mid.y - (start.y + end.y) / 2) < 1e-8)
    const a = path[k - 1],
      b = path[k]
    assert.throws(() => checkPress(a, { ...b, jaw: b.jaw - 2 }), /interlock/)
    assert.throws(() => checkPress(a, { ...b, z: contactZ - 0.001 }), /interlock/)
    assert.throws(() => checkPress(a, { ...b, y: b.y + 0.01 }), /off guide/)
  }
  const block = advance(draws[0], path.length, 1)
  assert.ok(block.halt && block.time === draws.at(-1)! + 3)
})
test('Normal-offset paper stays clear of the sphere including the unloading branch', () => {
  const { gauge: t, radius: R } = tool
  const bounds = contactBounds()
  assert.ok(bounds.minStretch >= 0.994 && bounds.maxStretch < 1.00764)
  assert.throws(() => contactBounds(0.1), /clearance/)
  for (let k = 0; k <= 20; k++) {
    const h = (k * tool.depth) / 20
    let previous = -1
    for (let i = 0; i <= 400; i++) {
      const r = (tool.footprint * i) / 200
      const top = section(r, t / 2, h),
        bottom = section(r, -t / 2, h)
      assert.ok(Math.abs(Math.hypot(top.r - bottom.r, top.z - bottom.z) - t) < 1e-12)
      assert.ok(top.r > previous)
      previous = top.r
      const distance = Math.hypot(top.r, R + t - h - top.z)
      assert.ok(i === 0 ? Math.abs(distance - R) < 1e-12 : distance > R)
      if (r >= tool.footprint) assert.equal(bottom.z, 0)
    }
  }
})
