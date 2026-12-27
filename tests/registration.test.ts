import test from 'node:test'
import assert from 'node:assert/strict'
import {
  angle,
  axialMismatch,
  bestAxis,
  bestHeight,
  h0,
  h1,
  halfWidth,
  lineLength,
  minimum,
  offset,
  registration,
  stripBounds,
  stripPoint,
  stackedPoint,
} from '../src/physics/registration.ts'
import { screen } from '../src/physics/prefold.ts'
import { half, origins, pleat, last } from '../src/physics/pleat.ts'
import { beak, numberAt, lineEnd } from '../src/physics/pleatProbe.ts'
import { pitch } from '../src/physics/rollProfile.ts'
const { PI, min, hypot, cos, sin, abs } = Math
const near = (a: number, b: number) => assert.ok(abs(a - b) < 1e-9, a + ' != ' + b)
type XY = { x: number; y: number }
const dist = (a: XY, b: XY) => hypot(a.x - b.x, a.y - b.y)
test('folding every other source sector onto its neighbour reproduces the same guide mark', () => {
  const u = PI / 16
  near(minimum, 5.541769440932395)
  near(bestHeight, 1.7933380548966844)
  assert.ok(bestHeight > h0 && bestHeight < h1 && h1 < lineEnd)
  for (const h of [
    bestHeight,
    ...Array.from({ length: 101 }, (_, j) => h0 + ((h1 - h0) * j) / 100),
  ]) {
    const v = registration(h)
    let gap = Infinity
    for (let i = 0; i < 8; i++) {
      const a = v.points[i].ideal,
        t = -PI / 4 + (i + (i % 2)) * u
      assert.equal(numberAt(a.x, a.y), i + 1)
      near(a.x * cos(t) + a.y * sin(t), v.x)
      near((a.y * cos(t) - a.x * sin(t)) * (i % 2 ? -1 : 1), h)
      if (i) gap = min(gap, dist(a, v.points[i - 1].ideal))
    }
    near(gap, v.shortest)
    assert.ok(gap <= 2 * bestHeight + 1e-12 && v.turn < 116.5 && v.required > 0.03056)
    near(v.turn, (((gap * screen) / (half * (1 - screen))) * 180) / PI)
    near(v.required * (gap + PI * half), PI * half)
  }
})
test('the radial lower bound follows from chord lengths even for nonparallel fold axes', () => {
  near(registration(2).floor, 21.140119678209075)
  assert.ok(registration(2).floor > beak)
  for (const h of [h0, bestHeight, 2, h1]) {
    const { floor, r } = registration(h)
    const lo = r / (1 + screen)
    for (const dr of [-0.0001, 0, 0.0001]) {
      const hi = floor + dr
      const lengths = [lo, hi].flatMap((a) =>
        [lo, hi].map((b) => dist({ x: a, y: 0 }, { x: b * cos(PI / 14), y: b * sin(PI / 14) })),
      )
      if (!dr) near(Math.max(...lengths), minimum)
      else assert.equal(Math.max(...lengths) > minimum, dr > 0)
    }
  }
})
test('all eight targets are congruent to their source strips, inside the ideal wedge, and separated through thickness', () => {
  const g = pleat(last)
  const paper = origins(10.72)
  const ys = [...paper.map((v) => -v).reverse(), ...paper]
  const order = [...ys].sort((a, b) => g.at(a).v - g.at(b).v)
  for (let i = 0; i < 8; i++) {
    const p = stripPoint(i, h0),
      q = stripPoint(i, h1),
      w = stripPoint(i, h0, halfWidth)
    const a = stackedPoint(i, h0),
      b = stackedPoint(i, h1),
      c = stackedPoint(i, h0, halfWidth)
    near(a.v, (order.indexOf(ys[i]) - 3.5) * pitch)
    near(dist(p, q), lineLength)
    near(dist(p, w), halfWidth)
    near(dist(q, w), hypot(b.x - c.x, b.h - c.h))
    const det = (a.x - b.x) * (a.h - c.h) - (a.x - c.x) * (a.h - b.h)
    const jac = (p.x - q.x) * (p.y - w.y) - (p.x - w.x) * (p.y - q.y)
    near(det / jac, (g.at(ys[i], half).v - g.at(ys[i]).v) / half)
    for (const hh of [h0, h1]) {
      for (const ww of [-halfWidth, halfWidth]) {
        const pt = stripPoint(i, hh, ww)
        assert.equal(numberAt(pt.x, pt.y), i + 1)
        assert.ok(pt.x > abs(pt.y) && pt.x < 63)
        const t = stackedPoint(i, hh, ww)
        assert.ok(t.h > 0 && t.h < t.x * Math.tan(PI / 16))
        assert.ok(hypot(t.x, t.h, t.v) <= (1 + screen) * hypot(pt.x, pt.y))
      }
    }
  }
  near(pitch - 2 * half, 0.012)
})
test('a strip pair clears point spacing but cannot be registered by a single straight cylindrical fold', () => {
  const { opposite, same, margin, targetDiameter, apexMargin } = stripBounds()
  near(opposite, 5.7255177340438985)
  assert.ok(
    min(same, opposite) > minimum && targetDiameter < minimum && margin > 0 && apexMargin > 0,
  )
  for (let i = 0; i < 7; i++) {
    const t = (angle(i) + angle(i + 1)) / 2
    near(axialMismatch(i), abs(offset(i) - offset(i + 1)) * cos((angle(i) - angle(i + 1)) / 2))
    assert.ok(axialMismatch(i) > 8.05)
    for (const h of [h0, 2, h1]) {
      const a = stripPoint(i, h),
        b = stripPoint(i + 1, h)
      near(abs((a.x - b.x) * cos(t) + (a.y - b.y) * sin(t)), axialMismatch(i))
    }
  }
})

test('tilting the axis to share the mismatch still leaves a residual at one end', () => {
  const { minimax, A, M, D } = bestAxis()
  near(minimax, 0.4733718594945381)
  for (let i = 0; i < 7; i++) {
    const m = (angle(i) + angle(i + 1)) / 2
    const ends = [h0, h1].map((h) => {
      const a = stripPoint(i, h),
        b = stripPoint(i + 1, h)
      return { x: b.x - a.x, y: b.y - a.y }
    })
    const s = i % 2 ? -1 : 1
    const axis = m + Math.atan2(s * A, -M)
    for (const [j, d] of ends.entries()) {
      near(d.x * cos(m) + d.y * sin(m), s * A)
      near(d.y * cos(m) - d.x * sin(m), M + (1 - 2 * j) * D)
      near(abs(d.x * cos(axis) + d.y * sin(axis)), minimax)
    }
    for (let k = 0; k < 1800; k++) {
      const t = (k * PI) / 1800
      assert.ok(Math.max(...ends.map((d) => abs(d.x * cos(t) + d.y * sin(t)))) >= minimax - 1e-12)
    }
  }
})
