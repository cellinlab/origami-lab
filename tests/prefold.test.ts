import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bend, creases, limit, sheetAt, junction, gauge, screen } from '../src/physics/prefold.ts'
import { bodyMotion } from '../src/physics/body.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { squareStart, stop, certificate, witness, startSheet } from '../src/physics/squareStart.ts'
import audit from '../src/physics/prefold-check.json' with { type: 'json' }
const near = (a: number, b: number, tol = 1e-9) =>
  assert.ok(Math.abs(a - b) < tol, a + ' differs from ' + b)
const same = (a: Vector3, b: Vector3) => near(a.distanceTo(b), 0)
const flat = simulate(1)

test('closed full paper covers the square including all four free rims', () => {
  for (const [i, { start, duration }] of creases.entries()) {
    const state = bend(start + duration / 2, 2)
    const sheet = sheetAt(state)
    const { skin, n, sample } = bodyMotion(sheet, sheet)
    const { p } = sample(0)
    assert.equal(skin.length, audit.results[i].boundary)
    let area = 0
    for (const [a, b, c] of sheet.faces) {
      const x = sheet.u[b].clone().sub(sheet.u[a]),
        y = sheet.u[c].clone().sub(sheet.u[a])
      const signed = x.cross(y).z / 2
      assert(signed > 0)
      area += signed
    }
    near(area, 22500, 1e-7)
    const edges = new Set<number>()
    for (const f of skin)
      for (let j = 0; j < 3; j++) {
        const key = f[j] * n * 2 + f[(j + 1) % 3]
        assert(!edges.has(key))
        edges.add(key)
      }
    for (const e of edges) assert(edges.has((e % (2 * n)) * (2 * n) + Math.floor(e / (2 * n))))
    for (let j = 0; j < n; j++) {
      near(p[j].distanceTo(p[j + n]), gauge)
      same(p[j], state.map(sheet.u[j].clone().setZ(gauge / 2)))
      same(p[j + n], state.map(sheet.u[j].clone().setZ(-gauge / 2)))
    }
    for (const s of [state.w, 24, 62]) {
      const z = (gauge / 2) * Math.sign(state.angle)
      const front = state.transverse.clone().multiplyScalar(s).setZ(z)
      const back = state.transverse.clone().multiplyScalar(-s).setZ(z)
      near(state.map(front).distanceTo(state.map(back)), limit(2).gap)
    }
  }
})

test('pre-creases reopen on the same material and the ideal thin limit follows the lesson', () => {
  for (const t of [1, 1.25, 1.5, 2, 2.34, 2.5, 3, 3.125, 3.375, 3.625, 4, 4.2, 4.375, 4.9, 5]) {
    const state = bend(t, 1e-8),
      ideal = simulate(t)
    flat.forEach((p, i) => near(state.map(p).distanceTo(ideal[i]), 0, 1e-7))
  }
  for (const t of [2, 3, 4, 5]) {
    const a = bend(t, 2, gauge, t - 2)
    const b = t < 5 ? bend(t, 2) : squareStart(5)
    for (const p of flat)
      for (const z of [-gauge / 2, 0, gauge / 2]) {
        const u = p.clone().setZ(z)
        same(a.map(u), b.map(u))
      }
  }
})

test('first loss of injectivity is found inside the fold even though both ends are flat', () => {
  const threshold = limit(2).minRadius
  near(threshold, 1.775)
  near(limit(threshold).gap, 3.479)
  near(limit(threshold).strain, screen)
  assert.equal(limit(2).contact, null)
  for (const r of [0.015, gauge / 2]) {
    for (const [j, t] of limit(r).contact!.entries()) {
      const state = bend(t, r)
      assert.equal(state.i, j)
      near(state.strain, 1)
      assert(bend(t - 1e-4, r).strain < 1)
      const h = (Math.sign(state.angle) * gauge) / 2
      const pair = [-1, 1].map((sign) =>
        state.transverse
          .clone()
          .multiplyScalar((sign * state.w) / 2)
          .setZ(h),
      )
      same(state.map(pair[0]), state.map(pair[1]))
      const peak = bend(creases[j].start + creases[j].duration / 2, r)
      if (r < gauge / 2) assert(peak.cross(0, h).stretch < 0)
      for (const v of [j + 1, j + 2]) assert.equal(bend(v, r).strain, 0)
    }
  }
  assert.throws(() => bend(1, 0))
  assert.throws(() => bend(5.1, 2))
  assert.throws(() => limit(1, NaN))
})

test('reference square-base rays and the unrounded chart agree with the original mechanism', () => {
  const final = junction(6, 2)
  near(junction(5, 2).max, 0)
  near(junction(5.5, 2).max, final.max / 2)
  near(final.max, Math.PI / Math.sin(Math.PI / 8))
  assert.equal(final.angles.filter((v) => v > 3).length, 6)
  for (const t of [5, 5.08, stop, 5.5, 5.88, 5.99]) {
    const pose = simulate(t, true),
      shape = squareStart(t, 0)
    flat.forEach((p, i) => same(shape.map(p), pose[i]))
  }
})

test('smooth junction has an injective thick prefix and an explicit later compression witness', () => {
  const cert = certificate(stop)
  assert(cert.clear && cert.within)
  near(cert.lower, audit.square.bounds.lower)
  near(cert.upper, audit.square.bounds.upper)
  const corners = startSheet(stop, 8)
  for (const t of [5, 5.07, stop]) {
    const chart = squareStart(t)
    for (const p of corners.u) {
      const { center, normal, u, v } = chart.frame(p)
      near(normal.dot(u), 0)
      near(normal.dot(v), 0)
      near(normal.length(), 1)
      same(chart.map(p), center)
      for (const z of [-gauge / 2, 0, gauge / 2]) {
        const q = p.clone().setZ(z)
        for (const dir of [
          new Vector3(1, 0, 0),
          new Vector3(0, 1, 0),
          new Vector3(1, 2, -3).normalize(),
        ]) {
          const derivative = chart
            .map(q.clone().addScaledVector(dir, 1e-4))
            .sub(chart.map(q.clone().addScaledVector(dir, -1e-4)))
            .multiplyScalar(5000)
          assert(derivative.length() >= cert.lower && derivative.length() <= cert.upper)
        }
      }
    }
  }
  near(squareStart(witness).frame(new Vector3()).v.length(), 1 - screen)
  assert(
    squareStart(witness + 0.001)
      .frame(new Vector3())
      .v.length() <
      1 - screen,
  )
  assert(!certificate(witness).within)
  assert.throws(() => startSheet(witness))
  assert.equal(
    audit.results.reduce((s, r) => s + r.intervals, 0),
    664,
  )
  assert(
    audit.results.every(
      (r) => !r.accepted && r.minGauge < gauge && r.minJ > 0 && r.lower > 0.98 && r.upper < 1.02,
    ),
  )
})
