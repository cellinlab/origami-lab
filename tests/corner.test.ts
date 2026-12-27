import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { simulate } from '../src/models/crane/fold.ts'
import { material, mm, billSlope, triangles } from '../src/models/crane/pattern.ts'
import { reach } from '../physics/corner/reach.ts'
import {
  correlate,
  decodeCorner,
  heading,
  tutorialHeading,
  coverage,
  original,
  targets,
  witness,
  normalBudget,
  length,
  join,
  type Piece,
} from '../src/physics/corner.ts'
import { displayTrack } from '../src/physics/press.ts'
import { decodePress } from '../src/physics/square.ts'
import report from '../src/physics/corner.json' with { type: 'json' }

const file = (name: string) =>
  Uint8Array.from(readFileSync('public/physics/' + name + '.bin')).buffer
const wing = decodeCorner(file('wing'), 'wing'),
  neck = decodeCorner(file('neck'), 'neck')
const path = correlate(wing, neck)
const close = (x: number, y: number, eps = 1e-8) => assert.ok(Math.abs(x - y) < eps, x + ' vs ' + y)
test('two free boundaries preserve the exact initial press chart and both skins', () => {
  const base = decodePress(file('square'), file('guide')).at(1)
  for (const p of [wing, neck]) {
    const data = file(p.piece)
    assert.equal(
      createHash('sha256').update(new Uint8Array(data)).digest('hex'),
      report[p.piece].hash,
    )
    assert.equal(p.count, report[p.piece].count)
    for (let j = 0; j < 60; j++) {
      const a = (length * (j % 13)) / 12,
        b = (length * (j % 5)) / 4
      const ref = base.frame(original(p.piece, a, b))
      const now = p.at(0).frame(a, b)
      close(now.center.distanceTo(ref.center), 0, 1e-10)
      close(now.normal.distanceTo(ref.normal), 0, 1e-10)
    }
    assert.throws(() => decodeCorner(data.slice(0, -4), p.piece))
    assert.throws(() => p.at(2))
    assert.throws(() => p.at(0.5).frame(0, 33))
  }
  assert.equal(path.count, report.count)
  assert.throws(() => correlate(neck, wing))
  assert.throws(() => path.sample(-0.1))
})
test('settling freezes opposite corner and precrease retraces all 27 chords', () => {
  close(path.sample(join + 25).neck, join / neck.count)
  close(path.sample(wing.count + 1).wing, 1)
  const i = neck.times.indexOf(16.2)
  assert.equal(neck.times.indexOf(16), i - 27)
  assert.equal(neck.times.indexOf(16.4), i + 27)
  for (let j = 1; j <= 27; j++) {
    assert.deepEqual(neck.poles(i - j), neck.poles(i + j))
    close(32.4 - neck.times[i - j], neck.times[i + j])
  }
  const at = displayTrack(neck, 8)
  const a = at((i - 1) / neck.count),
    b = at(i / neck.count),
    m = at((i - 0.25) / neck.count)
  for (const sign of [-1, 1]) {
    const p = (s: typeof m) => s.x[15].clone().addScaledVector(s.d[15], sign)
    close(p(a).lerp(p(b), 0.75).distanceTo(p(m)), 0)
  }
})
test('intersecting material marks separate and no inter-crop chord requires extension', () => {
  const { wing: w, neck: n } = path.sample(witness.k)
  const d = wing
    .at(w)
    .frame(...witness.wing)
    .center.sub(neck.at(n).frame(...witness.neck).center)
  close(d.length(), 2.505526, 1e-6)
  assert.ok(d.sub(new Vector3(...witness.offset)).length() < 5e-7)
  const v = path.sample(140)
  const x = wing.at(v.wing).frame(0, length).center,
    y = neck.at(v.neck).frame(length, 0).center
  const distance = 150 - 2 * length
  assert.ok(x.distanceTo(y) < distance)
  x.y += 5.8
  y.y -= 6.6
  close(x.distanceTo(y) / distance, 1.12870953, 1e-7)
  const bound = reach(wing, neck)
  assert.ok(bound.ratio < 1 && bound.ratio > 0.996)
  assert.equal(bound.index, 432)
})
test('three material marks distinguish near-final turn from a failed precrease', () => {
  const theta = (2 * Math.atan(1 / billSlope) * 180) / Math.PI
  close(tutorialHeading(16), 0)
  close(tutorialHeading(16.2), theta)
  close(tutorialHeading(17), theta)
  close(heading(neck.at(neck.times.indexOf(16.2) / neck.count)), 1.65424, 1e-5)
  close(heading(neck.at(1)), 70.29887, 1e-5)
  const w = targets('wing')(wing.at(1), 9),
    n = targets('neck')(neck.at(1), 17)
  assert.ok(w.max < 3 && w.tip < 0.76)
  assert.ok(n.max > 14 && n.max < 15 && n.tip < 1.6)
})
// Independently intersect the tutorial triangles in the material chart.
// Each angular sector contributes one mark with alternating orientation.
function expected(piece: Piece, t: number) {
  const x = simulate(t, true)
  const facets = triangles.map(({ ids }) => {
    const [a, b, c] = ids.map((i) => material[i].clone().multiplyScalar(mm))
    const [r, s, h] = ids.map((i) => x[i])
    const u = b.sub(a),
      v = c.sub(a)
    return { a, u, v, det: u.cross(v), r, s, h }
  })
  return (angle: number, radius: number) => {
    const mark = original(piece, radius * Math.cos(angle), radius * Math.sin(angle))
    for (const { a, u, v, det, r, s, h } of facets) {
      const dx = mark.x - a.x,
        dy = mark.y - a.y
      const j = (dx * v.y - dy * v.x) / det,
        k = (u.x * dy - u.y * dx) / det
      if (Math.min(j, k, 1 - j - k) < -1e-9) continue
      const p = r
        .clone()
        .multiplyScalar(1 - j - k)
        .addScaledVector(s, j)
        .addScaledVector(h, k)
      const sign = Math.sign(((s.x - r.x) * (h.y - r.y) - (h.x - r.x) * (s.y - r.y)) / det)
      return { p, sign }
    }
    throw Error('missing mark')
  }
}
test('the tutorial stacks opposed marks that a smooth normal plate cannot flatten exactly', () => {
  for (const t of [9, 16, 16.2, 17]) {
    const wing = t === 9
    const piece = wing ? 'wing' : 'neck'
    const count = wing ? 2 : 8,
      width = Math.PI / (wing ? 8 : 16)
    const f = expected(piece, t)
    const budget = normalBudget(piece)
    assert.ok(budget.needed > 5.46 && budget.needed < 5.47)
    close(budget.angle, wing ? 128.518 : 64.57, 1e-3)
    for (let i = 0; i < 21; i++)
      for (let j = 0; j < 21; j++) {
        const r = 6 + 0.4 * i,
          theta = (0.1 + 0.04 * j) * width
        const first = f(theta, r)
        for (let k = 1; k < count; k++) {
          const g = f(k * width + (k % 2 ? width - theta : theta), r)
          close(g.p.distanceTo(first.p), 0, 1e-7)
          assert.equal(g.sign, first.sign * (k % 2 ? -1 : 1))
        }
      }
    if (t === 9 || t === 17) {
      const open = expected(piece, t - 0.04)
      const marks = Array.from({ length: count }, (_, k) => open((k + 0.5) * width, 10).p.z)
      assert.ok(Math.min(...marks.slice(0, count / 2)) > Math.max(...marks.slice(count / 2)))
    }
  }
})
test('do not count absent sectors as a correct order', () => {
  assert.deepEqual(coverage(wing, 9), {
    expected: 2,
    rays: 441,
    min: 0,
    max: 2,
    complete: 216,
    correct: 216,
  })
  assert.equal(coverage(neck, 16.2).complete, 0)
  assert.deepEqual(coverage(neck, 17), {
    expected: 8,
    rays: 441,
    min: 0,
    max: 4,
    complete: 0,
    correct: 0,
  })
})
