import guided from '../src/physics/guide.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Triangle, Vector3 } from 'three'
import { gauge, screen } from '../src/physics/prefold.ts'
import { decodeSquare, decodePress, expandSquare, skinPair } from '../src/physics/square.ts'
import { displayTrack, locateLayers, sectionPath, pinchProbe } from '../src/physics/press.ts'
import { microscope } from '../src/physics/spacing.ts'
import { cornerSpread, paperCorners } from '../src/physics/corners.ts'
import { cornerBounds, tracePress } from '../physics/square/turn.ts'
import history from '../src/physics/history.json' with { type: 'json' }
import before from '../src/physics/square.json' with { type: 'json' }
import report from '../src/physics/press.json' with { type: 'json' }

const load = (name: string) =>
  Uint8Array.from(readFileSync('public/physics/' + name + '.bin')).buffer
const hash = (b: ArrayBuffer) => createHash('sha256').update(new Uint8Array(b)).digest('hex')
const bytes = load('press'),
  base = load('square')
const field = decodePress(base, bytes)
const { count } = field
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-9, x + ' differs from ' + y)
}

test('continuation byte identity, angle and range are mandatory', () => {
  assert.equal(hash(bytes), report.hash)
  assert.equal(hash(base), report.predecessor)
  assert.equal(hash(expandSquare(bytes, true)), report.expandedHash)
  assert.equal(report.predecessor, before.hash)
  assert.equal(report.angle, field.inc)
  assert.equal(report.count, count)
  assert.equal(report.cells, field.cells)
  assert.equal(report.gauge, gauge)
  assert.equal(report.screen, screen)
  const changed = bytes.slice(0)
  new Uint8Array(changed)[41] ^= 1
  assert.throws(() => decodePress(base, changed), /joint/)
  const angle = bytes.slice(0)
  new DataView(angle).setFloat64(12, 1.55, true)
  assert.throws(() => decodePress(base, angle), /predecessor/)
  assert.throws(() => decodeSquare(bytes))
  assert.throws(() => decodePress(base, bytes.slice(0, -1)))
  for (const q of [-0.0001, 1.0001, NaN]) assert.throws(() => field.at(q))
  const a = decodeSquare(base).at(before.end).grid(28)
  const b = field.at(0).grid(28)
  for (const [i, p] of a.x.entries()) {
    near(p.distanceTo(b.x[i]), 0)
    near(a.d[i].distanceTo(b.d[i]), 0)
  }
})

test('all 88 slabs cover the entire material and the arch still resists closure', () => {
  assert.equal(count, 88)
  assert.equal(report.spans.length, count)
  assert.equal(report.samples.length, count + 1)
  assert.equal(report.mesh.triangles, 4 * report.mesh.n ** 2 + 8 * report.mesh.n)
  assert.equal(report.mesh.n, 160)
  assert.equal(report.mesh.clearance, 2e-5)
  for (const [i, r] of report.spans.entries()) {
    assert.equal(i, r.i)
    assert.ok(r.clear === 1 && r.room === 1 && r.unresolved === 0 && r.cells >= field.cells ** 2)
    assert.ok(r.lower > 1 - screen && r.upper < 1 + screen)
    assert.ok(
      r.envelope >= r.extent &&
        r.extent >= report.samples[i + 1].height &&
        r.envelope >= report.samples[i].height,
    )
  }
  const a = report.samples[0],
    b = report.samples.at(-1)!
  near(a.reach, before.reach)
  near(a.vertical, before.vertical)
  assert.ok(b.height > 37.59 && report.spans.at(-1)!.extent < 37.71 && a.height > 46)
  assert.ok(b.reach > 8.23 && b.reach < 8.24 && b.vertical > 2.49 && b.vertical < 2.5)
  const sheet = field.at(1).grid(report.mesh.n)
  near(sheet.x[0].distanceTo(sheet.x.at(-1)!), b.vertical)
  near(sheet.x[report.mesh.n].distanceTo(sheet.x.at(-report.mesh.n - 1)!), b.reach)
})

test('an interior time gives the upper bound on the skin gap', () => {
  const gap = report.spacing
  const k = gap.at * count
  assert.ok(k > 23 && k < 24)
  const state = field.at(gap.at)
  const pair = skinPair(state, gap.uv)
  assert.deepEqual(pair.sides, gap.sides)
  near(pair.rest, gap.rest)
  near(pair.separation, gap.separation)
  assert.ok(
    pair.rest >= gap.cutoff &&
      gap.minimum === 0.05495 &&
      gap.separation < 0.05496 &&
      gap.separation > gap.minimum,
  )
  for (const i of [23, 24])
    assert.ok(skinPair(field.at(i / count), gap.uv).separation > pair.separation)
  const zoom = microscope(state, gap)
  near(zoom.left.distanceTo(pair.left), 0)
  near(zoom.right.distanceTo(pair.right), 0)
})

test('rendered skins interpolate the audited knot meshes without changing directors', () => {
  const mesh = displayTrack(field, report.mesh.n)
  assert.throws(() => mesh(1.01))
  const a = mesh(12 / count),
    b = mesh(13 / count)
  const mid = mesh(12.4 / count)
  assert.deepEqual(mid.faces, a.faces)
  for (let i = 0; i < a.count; i += 17)
    for (const sign of [-1, 1]) {
      const v = a.x[i].clone().addScaledVector(a.d[i], sign)
      const w = b.x[i].clone().addScaledVector(b.d[i], sign)
      const p = mid.x[i].clone().addScaledVector(mid.d[i], sign)
      near(v.lerp(w, 0.4).distanceTo(p), 0)
    }
  const end = mesh(1)
  near(end.x[0].distanceTo(end.x.at(-1)!), report.samples.at(-1)!.vertical)
  near(mesh(0).x[0].distanceTo(field.at(0).map(a.u[0])), 0)
})

test('the step 9 and 17 patches stay far from the later independent bends throughout pressing', () => {
  const trace = tracePress(field)
  for (const [i, row] of history.entries()) {
    assert.equal(row.step, trace[i].step)
    assert.equal(row.step, report.trace[i].step)
    near(trace[i].bound, report.trace[i].bound)
    assert.ok(trace[i].bound < 1.25 && row.later[0] > 90)
    for (let k = 0; k <= count * 2; k++) {
      const state = field.at(k / (2 * count))
      const p = row.xy.map((v) => state.map(new Vector3(...v)))
      const [a, b] = row.faces.map(([i, j, k]) =>
        Triangle.getNormal(
          p[row.ids.indexOf(i)],
          p[row.ids.indexOf(j)],
          p[row.ids.indexOf(k)],
          new Vector3(),
        ),
      )
      assert.ok((a.angleTo(b) * 180) / Math.PI <= trace[i].bound)
    }
  }
})

test('two complete viewing windows retain different ply counts, despite successful CCD', () => {
  const { windows } = report
  assert.deepEqual(
    windows.map((w) => [w.x, w.radius, w.layers.length]),
    [
      [5, 0.1, 2],
      [15, 0.5, 4],
    ],
  )
  const section = sectionPath(field.at(1).grid(160))
  assert.ok(section.includes('L') && !section.includes('NaN'))
  for (const probe of windows) {
    assert.throws(() => locateLayers(field.at(0.5), field.cells, probe, probe.radius + 0.001))
    for (let k = 0; k <= count * 2; k++) {
      const state = field.at(k / (count * 2))
      for (const dx of [-probe.radius, 0, probe.radius])
        for (const dy of [-probe.radius, 0, probe.radius]) {
          const hits = locateLayers(state, field.cells, probe, dx, dy)
          for (const [i, hit] of hits.entries()) {
            const box = probe.layers[i]
            const x = (hit.u - hit.v) / Math.SQRT2,
              y = (hit.u + hit.v - 150) / Math.SQRT2
            // The outer pair is on the end panels, the inner pair on the
            // side panel, in the same order as the analytic squash.
            assert.equal(Math.abs(x) < Math.abs(y), i === 0 || i === hits.length - 1)
            assert.equal(Math.sign(y), i < hits.length / 2 ? -1 : 1)
            assert.equal(hit.sign, i % 2 ? -1 : 1)
            assert.ok(box.minDet > 0.27)
            if (i) assert.ok(hit.z < hits[i - 1].z)
            if (!k && !dx && !dy) assert.ok(hit.z >= box.startZ[0] && hit.z <= box.startZ[1])
          }
        }
    }
  }
})

test('guidance brings both inner sheets into the central window and preserves their order', () => {
  const bytes = load('guide')
  assert.equal(hash(bytes), guided.hash)
  assert.equal(hash(expandSquare(bytes, true)), guided.expandedHash)
  const field = decodePress(base, bytes)
  assert.equal(field.count, 64)
  assert.equal(field.count, guided.spans.length)
  assert.equal(field.count, guided.count)
  assert.deepEqual(guided.samples[0], report.samples[0])
  const end = guided.samples.at(-1)!
  assert.ok(end.height > 40.24 && guided.spans.at(-1)!.extent < 40.28)
  assert.ok(end.reach > 2.32 && end.reach < 2.33 && end.vertical > 1.42 && end.vertical < 1.43)
  for (const [i, r] of guided.spans.entries()) {
    assert.equal(i, r.i)
    assert.ok(r.clear === 1 && r.room === 1 && r.unresolved === 0 && r.cells >= field.cells ** 2)
    assert.ok(r.lower > 1 - screen && r.upper < 1 + screen)
    assert.ok(
      r.envelope >= r.extent &&
        r.extent >= guided.samples[i + 1].height &&
        r.envelope >= guided.samples[i].height,
    )
  }
  const trace = tracePress(field)
  for (const [i, r] of trace.entries()) near(r.bound, guided.trace[i].bound)
  const { spacing: g } = guided
  assert.equal(g.at, 0)
  assert.equal(g.minimum, 0.07255)
  const pair = skinPair(field.at(g.at), g.uv, g.sides)
  near(pair.separation, g.separation)
  assert.ok(pair.separation >= g.minimum && pair.separation < g.minimum + 1e-5)
  assert.deepEqual(
    guided.windows.map((w) => [w.x, w.begin, w.end, w.layers.length]),
    [
      [5, 0, 2, 2],
      [15, 0, 64, 4],
      [5, 10, 64, 4],
    ],
  )
  for (const w of guided.windows) {
    for (let k = w.begin * 2; k <= w.end * 2; k++) {
      const state = field.at(k / (2 * field.count))
      for (const dx of [-w.radius, 0, w.radius])
        for (const dy of [-w.radius, 0, w.radius]) {
          const hits = locateLayers(state, field.cells, w, dx, dy)
          for (const [i, hit] of hits.entries()) {
            const x = (hit.u - hit.v) / Math.SQRT2,
              y = (hit.u + hit.v - 150) / Math.SQRT2
            assert.equal(Math.abs(x) < Math.abs(y), i === 0 || i === hits.length - 1)
            assert.equal(Math.sign(y), i < hits.length / 2 ? -1 : 1)
            assert.equal(hit.sign, i % 2 ? -1 : 1)
            assert.ok(w.layers[i].minDet > 0)
            if (i) assert.ok(hit.z < hits[i - 1].z)
            if (k === 2 * w.begin && !dx && !dy)
              assert.ok(hit.z >= w.layers[i].startZ[0] && hit.z <= w.layers[i].startZ[1])
          }
        }
    }
  }
  // A tangent moves through this window. No single layer count is
  // assigned for the transition, but full CCD must still cover it.
  assert.ok(!guided.windows.some((w) => w.x === 5 && w.begin <= 6 && w.end >= 6))
})

test('axial offset keeps adjacent corners apart even after opposite corners close', () => {
  const field = decodePress(base, load('guide'))
  const at = (i: number) => cornerSpread(paperCorners(field.at(i / field.count)))
  const before = at(48),
    after = at(64)
  assert.ok(before.diameter > 5.45 && before.diameter < 5.46)
  assert.ok(before.offset > 4.38 && before.offset < 4.39)
  assert.ok(after.offset > 2.79 && after.offset < 2.8)
  assert.ok(after.diameter > 3.11 && after.diameter < 3.12)
  assert.ok(after.diameter > Math.max(after.reach, after.vertical))
  near(after.diameter, Math.hypot(after.reach / 2, after.vertical / 2, after.offset))
  const bounds = cornerBounds(field)
  assert.equal(bounds.length, guided.corners.length)
  for (const [i, bound] of bounds.entries()) {
    near(bound, guided.corners[i])
    for (const t of [0, 0.1, 0.5, 0.87, 1]) assert.ok(at(i + t).diameter < bound)
  }
  assert.ok(Math.max(...bounds.slice(48)) < 5.46)
  assert.ok(Math.max(...bounds.slice(-2)) < 3.21)
  assert.throws(() => cornerSpread([]))
  assert.throws(() => cornerBounds(decodeSquare(base)))
})

test('displayed tip markers use all four corners of the separate render mesh', () => {
  const field = decodePress(base, load('guide'))
  const n = guided.mesh.n
  for (const k of [0, 48, 64]) {
    const state = field.at(k / field.count)
    const { x, count } = state.grid(n)
    const spread = cornerSpread([x[n], x[count - 1 - n], x[0], x[count - 1]])
    const ref = cornerSpread(paperCorners(state))
    near(spread.diameter, ref.diameter)
    near(spread.center.distanceTo(ref.center), 0)
    near(spread.offset, ref.offset)
    near(spread.reach, guided.samples[k].reach)
    near(spread.vertical, guided.samples[k].vertical)
  }
})

test('the failed pinch had overlapping thickness fibres, the corrected pair separates', () => {
  // World centers and normals of these exact UVs at knot 3 of a rejected
  // continuation. Unsigned distances between outer faces alone miss overlap.
  const a = new Vector3(22.340547380820528, 15.11721475038485, -12.963610278369)
  const u = new Vector3(0.2202969642017147, 0.4330832096319578, 0.8740184100454579)
  const b = new Vector3(22.32605607944051, 15.088726202077344, -13.021103882120414)
  const v = new Vector3(-0.22029696094099618, -0.43308320108929454, -0.8740184151002831)
  near(u.length(), 1)
  near(v.length(), 1)
  const mid = a.distanceTo(b)
  near(mid, 0.06578076977871458)
  assert.ok(
    mid < gauge && a.addScaledVector(u, -mid / 2).distanceTo(b.addScaledVector(v, -mid / 2)) < 3e-9,
  )
  const field = decodePress(base, load('guide'))
  const state = field.at(pinchProbe.knot / field.count)
  const pair = skinPair(state, pinchProbe.uv)
  assert.deepEqual(pair.sides, pinchProbe.sides)
  near(pair.rest, 20.1183735122044)
  near(pair.mid, 0.21006500393415)
  near(pair.separation, 0.157426079197805)
  const zoom = microscope(state, pinchProbe)
  near(zoom.left.distanceTo(zoom.right), pair.separation)
  near(zoom.view.length(), 1)
  near(zoom.view.dot(zoom.up), 0)
  near(zoom.view.dot(zoom.sheet.d[((24 + 1) ** 2) >> 1]), 0)
})
