import { readMarks, oldTurn } from '../src/physics/spineProbe.ts'
import { positiveLimit, sharedBand } from '../src/physics/rollBack.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import {
  inspectRoll,
  doubleFlat,
  axes,
  clearances,
  frontStop,
  rollSteps,
  rollBack,
  rollIndex,
  stripPoint,
} from '../src/physics/rollBack.ts'
import {
  shoulder,
  firstArc,
  secondArc,
  over,
  R,
  pitch,
  crossSection,
  land,
  reaction,
} from '../src/physics/rollProfile.ts'
import { bill, billSlope, mm } from '../src/models/crane/pattern.ts'
import { kamiGauge } from '../src/physics/kami.ts'
import { broad } from '../src/physics/loose.ts'
import { certify } from '../physics/loose/roll.ts'
const { PI, sin, cos, hypot } = Math
const near = (a: number, b: number, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b)
const stops = [
  0,
  shoulder,
  firstArc - shoulder,
  firstArc,
  secondArc,
  secondArc + shoulder,
  land - shoulder,
  land,
]
test('continuous section bound covers all 128 unique intervals and both sides', () => {
  const a = certify()
  assert.ok(a.pairs > 90000 && a.boxes > 3500)
  assert.ok(clearances().lower > 0.98009 && clearances().upper < 1.02)
})
test('the precreases retrace identical states and the initial centre fold is inherited', () => {
  const indices = Array.from({ length: 337 }, (_, i) => rollIndex(i))
  assert.equal(new Set(indices).size, 129)
  for (const start of [24, 180]) {
    for (let i = 0; i <= rollSteps; i++) {
      assert.equal(indices[start + i], indices[start + 2 * rollSteps - i])
      assert.equal(indices[start + i], indices[start + 2 * rollSteps + i])
    }
  }
  for (const t of [0, 12, 24])
    for (const y of [-15, 0, 1.5, 20]) {
      assert.deepEqual(rollBack(t)(30, y, 0.036), broad(t).at(30, y, 0.036))
    }
  assert.throws(() => rollIndex(337))
})
test('continuous slope and bending moment at each junction, flat lands are separated', () => {
  for (const t of [0, 0.2, 0.73, 1]) {
    const sec = crossSection(t)
    for (const u of stops) {
      const a = sec(u - 1e-8),
        b = sec(u + 1e-8)
      near(a.angle, b.angle, 2e-8)
      near(hypot(a.v - b.v, a.d - b.d), 0, 3e-8)
      const l = reaction(u - 1e-8, t),
        r = reaction(u + 1e-8, t)
      near(l.moment, r.moment)
      near(l.shear, r.shear, 6e-8)
    }
    near(sec(firstArc).angle, t * (PI + over))
    near(sec(land).angle, t * PI)
  }
  for (const s of [land, land + 1, 20]) {
    const a = crossSection(1)(s, -kamiGauge / 2)
    near(crossSection(1)(a.v, -kamiGauge / 2).d - a.d, pitch - kamiGauge)
  }
})
test('unit speed and the offset metric agree with direct differentiation at all knots', () => {
  const h = 1e-5
  for (let k = 0; k <= rollSteps; k++) {
    const t = k / rollSteps,
      sec = crossSection(t)
    for (let i = 0; i < 120; i++) {
      const x = (land * (i + 0.5)) / 120
      for (const z of [-0.036, 0, 0.036]) {
        const p = sec(x - h, z),
          q = sec(x + h, z)
        near(hypot(p.v - q.v, p.d - q.d) / (2 * h), 1 + z * reaction(x, t).moment, 5e-8)
      }
    }
  }
})
test('both force and moment balance for the isolated elastic strip', () => {
  for (const t of [0.2, 0.65, 1]) {
    const sec = crossSection(t)
    let A = 0,
      B = 0,
      M = 0,
      negative = 0,
      positive = 0
    // Integrate the external traction directly in the deformed frame.
    for (let j = 1; j < stops.length; j++) {
      const du = (stops[j] - stops[j - 1]) / 4000
      for (let i = 0; i < 4000; i++) {
        const u = stops[j - 1] + du * (i + 0.5),
          { angle, v, d } = sec(u)
        const p = reaction(u, t).pressure
        const a = -sin(angle) * p * du,
          b = cos(angle) * p * du
        A += a
        B += b
        M += v * b + d * a
        negative = Math.min(negative, p)
        positive = Math.max(positive, p)
      }
    }
    assert.ok(positive > 0 && negative < 0)
    near(A, 0, 1e-6)
    near(B, 0, 1e-6)
    near(M, 0, 5e-6)
  }
})
test('the full probe segment is inside the annulus and the calculated flat endpoints map back to the same pair of plies', () => {
  for (const side of [0, 1]) {
    const x = inspectRoll(336, side, 40)
    near(x.lateral, side ? 4.605716405 : 4.044197869)
    assert.ok(x.flat)
    for (const u of [-12, 0, land, 20]) {
      const p = stripPoint(side, u)
      assert.ok(p.x > Math.abs(p.y) && hypot(p.x, p.y) < 63)
      near(axes[side].v(p.x, p.y), u)
      const a = new Vector3(...x.at(p.x, p.y, -0.036)),
        b = new Vector3(...x.at(p.x, p.y, 0.036))
      near(a.distanceTo(b), kamiGauge)
    }
    const short = doubleFlat(side, 40)!,
      long = doubleFlat(side, 50)!
    near(short.length, side ? 2.699 : 3.969, 0.001)
    assert.ok(short.length < short.width && long.length > long.width && long.centered < long.width)
    for (const l of [40, 50, 55]) {
      const span = doubleFlat(side, l)!
      for (const v of [span.lo, span.shift, span.hi]) {
        const X = l * cos(PI / 16) - v * sin(PI / 16),
          Z = l * sin(PI / 16) + v * cos(PI / 16)
        const origin = x.at(40, 0)
        const c = hypot(1, billSlope)
        const z = Z + (billSlope * origin[1] - origin[0]) / c
        const a = axes[side],
          sign = side ? -1 : 1
        const Y = z - 1.83 + broad(24).w0 + sign * broad(24).mid
        const s0 = a.v(X, Y),
          s1 = land + crossSection(1)(land).v - s0
        assert.ok(s0 < 1e-8 && s1 >= land - 1e-8)
        const low = x.at(X, sign * Y)
        const upper = x.at(X + a.nx * (s1 - s0), sign * (Y + a.ny * (s1 - s0)))
        near(bill * mm - (billSlope * upper[0] + upper[1]) / c, X)
        near((billSlope * upper[1] - upper[0]) / c, z)
        near(sign * (upper[2] - low[2]), pitch)
      }
    }
  }
  assert.equal(doubleFlat(1, 20), null)
  assert.throws(() => doubleFlat(0, 63))
  assert.equal(frontStop, 76)
  near(R, 1.87)
})

test('the same two marks that fail at the beak stay below the trial limit through the new fold', () => {
  const prior = oldTurn(0, kamiGauge)
  near(prior.compression, 6 / 7, 1e-7)
  near(prior.extension, 6 / 7, 1e-7)
  for (let i = 0; i <= 128; i++) {
    const { compression, extension } = readMarks(rollBack(i), kamiGauge)
    const fraction = Math.min(1, Math.max(0, (i - 24) / 52))
    near(compression, fraction * 0.01867218, 1e-7)
    near(extension, fraction * 0.019251337, 1e-7)
  }
})
test('a common shifted band fits a five millimetre window but never fits centered', () => {
  const common = sharedBand(50, 55)!
  near(common.shift, -4.237234969)
  near(common.margin, 0.740234667, 1e-7)
  assert.equal(sharedBand(40, 55), null)
  for (const side of [0, 1]) {
    const upper = positiveLimit(side)
    near(upper, side ? 1.185405046 : 2.423235602)
    assert.ok(upper < common.width / 2)
    for (let l = 20; l <= 60; l += 0.125) {
      const c = doubleFlat(side, l)
      if (c) assert.ok(c.hi <= upper)
      if (l >= 50 && l <= 55) {
        assert.ok(
          c && c.lo + common.width / 2 <= common.shift && c.hi - common.width / 2 >= common.shift,
        )
      }
    }
  }
})
