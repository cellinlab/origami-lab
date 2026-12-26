import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import history from '../src/physics/history.json' with { type: 'json' }
import { decodeSquare, expandSquare, skinPair } from '../src/physics/square.ts'
import { microscope, scaleMax } from '../src/physics/spacing.ts'
import { timeOf, squareStart } from '../src/physics/squareStart.ts'
import { bend, gauge, screen } from '../src/physics/prefold.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { spectrum } from '../physics/body/bulk.ts'
import audit from '../src/physics/square.json' with { type: 'json' }

const bytes = Uint8Array.from(readFileSync('public/physics/square.bin')).buffer
const field = decodeSquare(bytes)
const near = (x: number, y: number, tol = 1e-9) =>
  assert.ok(Math.abs(x - y) < tol, x + ' differs from ' + y)
const same = (x: Vector3, y: Vector3, tol = 1e-9) => near(x.distanceTo(y), 0, tol)
const origin = new Vector3()
const tip = new Vector3(150 / Math.SQRT2, 0, 0)
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0)
const normalized = (a: Vector3, b: Vector3) => a.clone().add(b).divideScalar(Math.SQRT2)

test('square report binds a bounded, complete control net', () => {
  assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), audit.hash)
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(expandSquare(bytes)))
      .digest('hex'),
    audit.expandedHash,
  )
  for (const offset of [20, 24]) {
    const bad = bytes.slice(0)
    new DataView(bad).setInt32(offset, 1, true)
    assert.throws(() => expandSquare(bad), /reflection/)
  }
  assert.equal(field.count, audit.spans.length)
  assert.equal(field.end, audit.end)
  assert.equal(gauge, audit.gauge)
  assert.equal(screen, audit.screen)
  for (const i of [0, 4, 8, 12]) {
    const bad = bytes.slice(0)
    new DataView(bad).setUint32(i, 0xffffffff, true)
    if (i === 12) new DataView(bad).setFloat64(i, NaN, true)
    assert.throws(() => decodeSquare(bad))
  }
  assert.throws(() => decodeSquare(bytes.slice(0, -1)))
  for (const t of [4.999, field.end + 1e-10, NaN]) assert.throws(() => field.at(t))
  const s = field.at(5)
  assert.throws(() => s.map(tip.clone().multiplyScalar(1.01)))
  assert.throws(() => s.map(origin.clone().setZ(gauge)))
  assert.throws(() => s.grid(5))
})

test('the entire sheet including its skins joins the unfolded end of step 5', () => {
  const s = field.at(5),
    previous = bend(5, 2)
  const { x, u, d } = s.grid(24)
  for (const [i, p] of u.entries()) {
    same(s.map(p), x[i])
    for (const sign of [-1, 0, 1]) {
      const q = p.clone().setZ((sign * gauge) / 2)
      same(s.map(q), previous.map(q))
      same(s.map(q), x[i].clone().addScaledVector(d[i], sign))
    }
  }
})

test('independent tutorial positions, sampled normal segments and differential bounds inside every interval', () => {
  const flat = simulate(1),
    eps = 2e-5
  for (const [i, r] of audit.spans.entries()) {
    assert.ok(
      r.unresolved === 0 &&
        r.lower > 1 - screen &&
        r.upper < 1 + screen &&
        r.clear === 1 &&
        r.room === 1 &&
        r.radius > 0 &&
        r.pairs >= field.cells ** 2 &&
        r.near + r.far >= r.pairs &&
        r.drift < (i < 87 ? 12 : i < 98 ? 14 : 26),
    )
    for (const f of [0.17, 0.5, 0.93, 1]) {
      const t = timeOf((i + f) * field.inc)
      const s = field.at(t),
        guide = squareStart(t, 0),
        ideal = simulate(t, true)
      flat.forEach((p, j) => assert.ok(s.map(p).distanceTo(ideal[j]) <= r.drift))
      for (const p of s.grid(10).u) {
        const v = s.frame(p)
        const error = v.center.distanceTo(guide.map(p))
        assert.ok(error <= r.drift)
        if (p.length() < 1e-8) assert.ok(error <= r.center)
        if (p.length() > 105) assert.ok(error <= r.corner)
        near(s.map(p.clone().setZ(-gauge / 2)).distanceTo(s.map(p.clone().setZ(gauge / 2))), gauge)
        if (Math.abs(p.x) + Math.abs(p.y) > 105) continue
        for (const z of [-gauge / 2, 0, gauge / 2]) {
          const at = p.clone().setZ(z)
          const derivative = (dir: Vector3) =>
            s
              .map(at.clone().addScaledVector(dir, eps))
              .sub(s.map(at.clone().addScaledVector(dir, -eps)))
              .divideScalar(2 * eps)
          const F: [Vector3, Vector3, Vector3] = [derivative(X), derivative(Y), v.normal]
          if (!z) {
            same(normalized(F[0], F[1]), v.du, 1e-7)
            same(normalized(F[0].clone().negate(), F[1]), v.dv, 1e-7)
          }
          const [lo, hi] = spectrum(F, F)
          assert.ok(Math.sqrt(lo) >= r.lower - 1e-7 && Math.sqrt(hi) <= r.upper + 1e-7)
        }
      }
    }
  }
})

test('no jump in speed at an angular knot and no artificial snap to the target', () => {
  const h = 1e-6
  for (let i = 1; i < field.count; i++) {
    const at = (da: number) => field.at(timeOf(i * field.inc + da))
    const a = at(-h),
      b = at(0),
      c = at(h)
    for (const p of [origin, tip, new Vector3(-13, 29, gauge / 2)]) {
      same(c.map(p).sub(b.map(p)).divideScalar(h), b.map(p).sub(a.map(p)).divideScalar(h), 0.02)
    }
  }
  const s = field.at(field.end)
  near(s.map(tip).distanceTo(s.map(tip.clone().negate())), audit.reach)
  near(audit.reach, 17.711496698756)
  const up = new Vector3(0, tip.x, 0)
  near(s.map(up).distanceTo(s.map(up.clone().negate())), 7.61068826374)
  const prior = field.at(timeOf(1.225))
  near(prior.map(tip).x * 2, 20.80994605478)
  near(prior.map(up).distanceTo(prior.map(up.clone().negate())), 70.92774479379)
  const previous = field.at(timeOf(1.0875))
  near(previous.map(up).distanceTo(previous.map(up.clone().negate())), 97.9728934711)
  assert.ok(audit.spans.some((r) => r.projection < 0 && r.far > 0))
  const v = s.frame(origin)
  const strain = normalized(v.du, v.dv).length() - 1
  assert.ok(Math.abs(strain) < screen && 1 - Math.cos(s.a) > 0.53)
  assert.ok(audit.polys[1].min < 0.9 && audit.polys.at(-1)!.min > 0.98)
})

test('reflection across either material axis preserves both skins in the unrotated frame', () => {
  for (let i = 0; i <= field.count; i++) {
    const s = field.at(timeOf(i * field.inc))
    const at = (p: Vector3) => s.map(p).applyAxisAngle(X, s.a)
    for (const z of [-gauge / 2, 0, gauge / 2]) {
      const p = new Vector3(23.8, 57.2, z),
        q = at(p)
      same(at(p.clone().setX(-p.x)), q.clone().setX(-q.x))
      same(at(p.clone().setY(-p.y)), q.clone().setY(-q.y))
    }
  }
})

test('history measures the two material triangles on the decoded surface', () => {
  for (const row of history) {
    assert.equal(row.turn.length, field.count + 1)
    for (const [k, angle] of row.turn.entries()) {
      const s = field.at(timeOf(k * field.inc))
      const at = (id: number) => s.map(new Vector3(...row.xy[row.ids.indexOf(id)]))
      const [a, b] = row.faces.map(([i, j, l]) =>
        at(j)
          .sub(at(i))
          .cross(at(l).sub(at(i)))
          .normalize(),
      )
      near(a.dot(b), Math.cos((angle * Math.PI) / 180))
    }
    assert.ok(
      Math.max(...row.turn.slice(0, 99)) < 1 &&
        Math.max(...row.turn) < (row.step === 9 ? 1.11 : 0.64) &&
        row.smooth < 14 &&
        row.forced > 90,
    )
  }
})

test('the close-up uses the verified surface at both sides and leaves a real gap', () => {
  const gap = audit.spacing,
    s = field.at(gap.at)
  const { sheet, left, right, view, up } = microscope(s)
  near(view.dot(up), 0)
  near(view.length(), 1)
  const pair = skinPair(s, gap.uv)
  assert.deepEqual(pair.sides, gap.sides)
  assert.ok(pair.rest >= gap.cutoff && gap.cutoff === 5)
  near(pair.rest, gap.rest)
  near(left.distanceTo(right), gap.separation)
  near(pair.mid - pair.separation, gauge)
  assert.ok(gap.minimum >= 0.07255 && gap.separation >= gap.minimum && gap.separation < 0.07256)
  for (const [i, p] of [left, right].entries()) {
    const k = Math.floor((0.25 + 0.5 * i) * sheet.count)
    same(sheet.x[k].clone().addScaledVector(sheet.d[k], gap.sides[i]), p)
  }
  for (const [k, u] of sheet.u.entries()) {
    same(sheet.x[k], s.map(u))
    near(sheet.d[k].length() * 2, gauge)
  }
  assert.equal(scaleMax, 26)
  const extent = audit.spans.at(-1)!.extent
  const high = s.map(new Vector3(40.72, 43.56, 0)).applyAxisAngle(X, s.a).y
  assert.ok(high * 2 > 46 && high * 2 < extent && extent < 46.16)
  assert.ok(audit.vertical < 8 && audit.reach < 18)
})
