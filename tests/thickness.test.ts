import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { crane } from '../src/models/crane/index.ts'
import { assisted, simulate } from '../src/models/crane/fold.ts'
import { readTrajectory, strainField } from '../src/physics/playback.ts'
import { filletRadius, makeBends } from '../src/physics/bends.ts'
import report from '../src/physics/report.json' with { type: 'json' }
import { pliesAt, strip } from '../physics/stack.ts'
import { arcPoint, probe, section } from '../src/physics/section.ts'

import { creaseBands, localFit, planBand, roomAt, ribbonPoint } from '../src/physics/ribbon.ts'

const bytes = Uint8Array.from(readFileSync('public/physics/crane-071.bin'))
const { pose, times } = await readTrajectory(bytes.buffer, crane)
const strain = strainField(crane)
const bends = makeBends(crane, report.thicknessMm)

test('corruption, truncation and invalid times cannot masquerade as audited data', async () => {
  const stale = bytes.slice()
  stale[99] ^= 1
  await assert.rejects(readTrajectory(stale.buffer, crane), /corrupt/)
  await assert.rejects(readTrajectory(bytes.slice(1).buffer, crane), /size/)
  for (const t of [NaN, Infinity, 0, 19]) assert.throws(() => pose(t), RangeError)
})
test('opened packet and local reverse guide remain isometric through every seam', () => {
  for (let i = 0; i <= 1700; i++) {
    const t = 1 + i / 100
    assert(Math.max(...strain(simulate(t, true, assisted))) < 1e-7, 'guide at ' + t)
  }
  for (const t of [1, 6, 9, 10, 11, 12, 17.4, 18]) {
    const reference = simulate(t === 17.4 ? 17 : t)
    simulate(t, true, assisted).forEach((v, i) => assert(v.distanceTo(reference[i]) < 1e-7))
  }
})
test('playback matches stored points and exact linear chords including between knots', () => {
  const stride = 8 + crane.material.length * 12
  const data = new DataView(bytes.buffer)
  let prev = pose(1)
  for (const [idx, t] of times.entries()) {
    const p = pose(t)
    p.forEach((v, i) =>
      v
        .toArray()
        .forEach((x, j) =>
          assert.equal(x, data.getFloat32(idx * stride + 8 + i * 12 + j * 4, true)),
        ),
    )
    if (idx) {
      const s = times[idx - 1]
      const mid = pose((s + t) * 0.5)
      const r = report.adjusted[Math.ceil(t) - 2]
      assert(
        Math.max(...strain(mid), ...strain(p)) <=
          Math.max(r.compressionBound, r.extensionBound) + 1e-9,
      )
      for (let i = 0; i < p.length; i++)
        assert(mid[i].distanceTo(prev[i].clone().lerp(p[i], 0.5)) < 1e-9)
      if (!r.bendFlags) for (const x of [mid, p]) assert.equal(bends(x).flags.length, 0)
    }
    prev = p
  }
})
test('negative controls, strain witnesses and the physical regression gate', () => {
  for (const r of report.adjusted) {
    assert.equal(r.hits + r.uncertain + r.hingeUnresolved, 0)
    const values = strain(pose(r.sampleTime))
    assert(Math.abs(values[r.sampleFace] - r.samplePeak) < 1e-9)
    assert(Math.abs(Math.max(...values) - r.samplePeak) < 1e-9)
  }
  for (const n of [9, 17]) {
    const raw = report.manual[n - 2]
    assert(raw.hits > 0 && raw.newEntry > n - 1 && raw.newEntry < n)
  }
  const petal = report.adjusted[7],
    bill = report.adjusted[15]
  assert(petal.bendFlags === 0 && petal.samplePeak < report.warn && petal.maxDeviationMm < 0.5)
  // Do not hide the known physical failures. Re-evaluate this expectation
  // with the material model when the first fully relieved path is found.
  assert(bill.samplePeak > report.warn && bill.bendFlags > 0)
  assert(bends(pose(16.45625)).flags.length > 0)
})
test('a perpendicular hinge fits a unit fillet, a closed one has zero room', () => {
  const a = new Vector3(-2, 0, 0),
    b = new Vector3(2, 0, 0),
    c = new Vector3(0, 1, 0)
  assert.equal(filletRadius(a, b, c, new Vector3(0, 0, 1)), 1)
  assert.equal(filletRadius(a, b, c, c), 0)
  assert.equal(filletRadius(a, b, c, c.clone().negate()), Infinity)
})

test('a four-layer base becomes two four-ply pages at the neck', () => {
  for (const t of [6, 10] as const) assert.equal(pliesAt(t, 5, 0).length, 4)
  const packet = pliesAt(12, -2, -30)
  assert.equal(packet.length, 8)
  for (const sign of [-1, 1]) assert.equal(packet.filter((p) => p.page === sign).length, 4)
  assert.throws(() => pliesAt(12, 0, 0))
  for (const layers of [1, 2, 4, 8]) {
    for (const radius of [1.5, 2, 3]) {
      const { slip, stuck } = strip(layers, 0.071, Math.PI, radius)
      assert(Math.abs(slip - Math.PI * (layers - 1) * 0.071) < 1e-10)
      assert(Math.abs(stuck - ((layers - 1) * 0.071) / (2 * radius + layers * 0.071)) < 1e-10)
    }
  }
})

// Cast from +Z through regular interior points. Do not call the renderer or its
// depth priority function. A shifted packet need not occupy the guide's pixels.
test('petal and tucked beak sections preserve the actual front/back stack', () => {
  const measured = { ...crane, simulate: pose }
  const petal = probe(measured, 9)!,
    bill = probe(measured, 17)!
  const fold = petal.stack
  assert.deepEqual(
    fold.map((a) => a.f * a.facet),
    [2, 1, 0, 4, -4, -0],
  )
  const pocket = bill.stack
  assert.deepEqual(
    pocket.map((a) => a.f * (a.tip ? 2 : 1)),
    [1, 1, 1, 1, 2, 2, 2, -2, -2, -2, -1, -1, -1, -1],
  )
  // Hold the release gate closed even though the non-incident CCD passes.
  // These pairs share material, so their sharp centerplanes can be closer
  // than d. Replacing the crease with a fitted arc remains necessary.
  for (const w of [petal, bill]) {
    assert(w.short.length > 0)
    for (const gap of w.short) assert(gap.edge.length > 0)
    assert(w.worst.delta > 0 && w.worst.delta < 0.03)
    const sec = section(measured, pose(w.step), w)!
    assert(sec.theta > 3)
    assert.equal((sec.theta * report.thicknessMm) / (4 * report.warn) <= sec.run, w.step === 9)
  }
})
test('cylindrical section preserves neutral arclength and through-thickness spacing', () => {
  const h = report.thicknessMm / 2
  for (const r of [2 * h, 10 * h, 50 * h])
    for (let i = 0; i <= 60; i++) {
      const theta = (Math.PI * i) / 60
      let length = 0,
        q = arcPoint(-3, theta, r)
      for (let j = 1; j <= 3000; j++) {
        const s = -3 + j * 0.002
        const p = arcPoint(s, theta, r),
          a = arcPoint(s, theta, r, h),
          b = arcPoint(s, theta, r, -h)
        assert(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - 2 * h) < 1e-10)
        length += Math.hypot(p[0] - q[0], p[1] - q[1])
        q = p
      }
      assert(Math.abs(length - 6) < 1e-5)
    }
  assert.throws(() => arcPoint(0, Math.PI, h, -h))
})

test('material panel limits ignore fan diagonals and distinguish midpoint from ray', () => {
  const d = report.thicknessMm
  const radius = d / (2 * report.warn)
  for (const t of [9, 17]) {
    const w = probe({ ...crane, simulate: pose }, t)!
    const bands = creaseBands(w)
    const hinge = section(crane, pose(t), w)!
    const p = localFit(w, hinge.theta, radius, d)
    assert(p.middle[0] > hinge.run)
    assert(p.middle.every((v, k) => v > p.required[k]))
    if (t === 9) {
      assert(p.fraction === 1 && p.available[0] > 11)
    } else {
      assert(p.stations.every((u) => Math.abs(u - 6.002) < 0.001))
      assert(Math.abs(p.middle[1] - 3.750128) < 1e-5)
      assert(Math.abs(p.available[1] - 2.256726) < 1e-5)
      assert(Math.abs(p.fraction - 0.297516) < 1e-5)
      assert(p.maxRadius < radius && p.stations.every((u) => u > p.end))
      // Correspondence and orientation at either end of the nested fold.
      for (const t of [12, 14, 16, 16.5, 17, 18]) {
        const guide = simulate(t, true, assisted)
        for (let k = 0; k < 2; k++)
          assert(guide[bands[0].edge[k]].distanceTo(guide[bands[1].edge[k]]) < 1e-7)
      }
    }
    // Independent pointwise classification against axial clipping.
    for (const theta of [0, 0.4, hinge.theta, Math.PI]) {
      const q = planBand(bands, theta, radius, d)
      for (let k = 0; k <= 200; k++) {
        const u = (k * q.length) / 200
        assert.equal(
          roomAt(bands, u).every((v, j) => v + 1e-8 >= q.required[j]),
          u >= q.start && u <= q.end,
        )
      }
    }
    assert.equal(planBand(bands, Math.PI, 20, d).fraction, 0)
  }
})
test('paired cylinders stay tangent with free slip for a full half turn', () => {
  const d = report.thicknessMm,
    h = d / 2
  const w = probe({ ...crane, simulate: pose }, 17)!
  const fit = localFit(w, Math.PI, 1.775, d)
  const r = Math.floor(fit.maxRadius * 1000) / 1000
  assert(r > 1.36 && r < 1.37 && h / r > report.warn)
  for (let i = 0; i <= 64; i++) {
    const theta = (Math.PI * i) / 64
    const patch = localFit(w, theta, r, d)
    assert(patch.stations.every((u) => u >= patch.start && u <= patch.end))
    assert(Math.abs(patch.slip - theta * d) < 1e-12)
    for (const sign of [-1, 1])
      for (let j = 0; j <= 100; j++) {
        const a = (Math.min(j / 85, 1) * theta) / 2
        const over = Math.max(0, j - 85) * 0.01
        const u = patch.stations[0]
        const p = (radius: number, offset: number) =>
          new Vector3(...ribbonPoint(u, sign * (radius * a + over), theta, r, radius, offset))
        assert(p(r, h).distanceTo(p(r + d, -h)) < 1e-11)
        assert(Math.abs(p(r, 0).distanceTo(p(r + d, 0)) - d) < 1e-11)
      }
  }
})
