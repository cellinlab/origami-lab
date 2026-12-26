import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { prism, inset, insidePair, fullSection, whole } from '../src/physics/prisms.ts'
import { interior, witness } from '../src/physics/interior.ts'
import { slab, sectionMap, solidSection } from '../src/physics/solids.ts'
import { Vector2, Vector3 } from 'three'
import { crane } from '../src/models/crane/index.ts'
import { mm, triangles, material } from '../src/models/crane/pattern.ts'
import { readRolling, traceMark } from '../src/physics/rolling.ts'
import { makeBends } from '../src/physics/bends.ts'
import { probe, orderMap } from '../src/physics/section.ts'
import report from '../src/physics/rolling.json' with { type: 'json' }

const get = (name: string) => Uint8Array.from(readFileSync('public/physics/' + name + '-071.bin'))
const seed = get('crane'),
  patch = get('rolling')
const { times, pose, grid, fixed, strain } = await readRolling(seed.buffer, patch.buffer, crane)
const bend = makeBends(crane, report.thicknessMm)

test('reconstructed trajectory is byte-identical to the CCD input', async () => {
  assert.equal(times.length, 1205)
  const corrupt = patch.slice()
  corrupt[corrupt.length - 1] ^= 1
  await assert.rejects(readRolling(seed.buffer, corrupt.buffer, crane), /corrupt/)
  await assert.rejects(readRolling(seed.buffer, patch.slice(1).buffer, crane), /incompatible/)
  assert.throws(() => grid(NaN), RangeError)
  const bytes = Buffer.alloc(seed.length)
  let off = 0
  for (const t of times) {
    off = bytes.writeDoubleLE(t, off)
    for (const v of pose(t)) for (const x of v.toArray()) off = bytes.writeFloatLE(x, off)
    if (t === 1) assert.deepEqual(pose(t), fixed(t))
  }
  assert.equal(off, bytes.length)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), report.worldHash)
})

test('one connected oriented disk covers the square at each knot and half-step', () => {
  const edges = new Map<string, number[][]>()
  const adj = material.map(() => new Set<number>())
  for (const { ids } of triangles)
    for (let i = 0; i < 3; i++) {
      const a = ids[i],
        b = ids[(i + 1) % 3]
      const key = [Math.min(a, b), Math.max(a, b)].join()
      if (!edges.has(key)) edges.set(key, [])
      edges.get(key)!.push([a, b])
      adj[a].add(b)
      adj[b].add(a)
    }
  assert.equal(material.length - edges.size + triangles.length, 1)
  const seen = new Set([0])
  for (const id of seen) for (const n of adj[id]) seen.add(n)
  assert.equal(seen.size, material.length)
  const boundary = new Map<number, number>()
  for (const pair of edges.values()) {
    assert(pair.length <= 2)
    const [[i, j], other] = pair
    if (other) assert.deepEqual(other, [j, i])
    else {
      assert(!boundary.has(i))
      boundary.set(i, j)
    }
  }
  const start = boundary.keys().next().value!
  let at = start
  const path = new Set<number>()
  while (!path.has(at)) {
    path.add(at)
    at = boundary.get(at)!
  }
  assert.equal(at, start)
  assert.equal(path.size, boundary.size)
  for (const [idx, t] of times.entries()) {
    for (const tau of idx ? [t, (times[idx - 1] + t) * 0.5] : [t]) {
      const uv = grid(tau)
      let area = 0
      for (const {
        ids: [a, b, c],
      } of triangles) {
        const size = uv[b].clone().sub(uv[a]).cross(uv[c].clone().sub(uv[a])) * mm * mm * 0.5
        assert(size > 0)
        area += size
      }
      assert(Math.abs(area - 22500) < 1e-7)
      for (const [i, j] of boundary) {
        const { x, y } = uv[i]
        assert(Math.abs(Math.abs(x) + Math.abs(y) - 2) < 1e-10)
        assert(uv[i].cross(uv[j]) > 1e-8)
        const mid = uv[i].clone().lerp(uv[j], 0.5)
        assert(Math.abs(Math.abs(mid.x) + Math.abs(mid.y) - 2) < 1e-10)
        if (Math.max(Math.abs(material[i].x), Math.abs(material[i].y)) > 1.99999)
          assert(uv[i].distanceTo(material[i]) < 1e-10)
      }
      const row = report.adjusted[Math.max(0, Math.ceil(t) - 2)]
      const q = pose(tau)
      assert.equal(bend(q).flags.length, 0)
      assert(
        Math.max(...strain(q, tau)) <= Math.max(row.compressionBound, row.extensionBound) + 1e-9,
      )
    }
  }
})

test('metric witnesses reproduce with the moving reference and tracked ink stays on the sheet', () => {
  for (const r of report.adjusted) {
    assert.equal(r.hits + r.uncertain + r.hingeUnresolved + r.bendFlags, 0)
    assert(Math.max(r.compressionBound, r.extensionBound) < report.warn)
    const t = r.sampleTime,
      x = pose(t),
      uv = grid(t)
    assert(Math.abs(strain(x, t)[r.sampleFace] - r.samplePeak) < 1e-9)
    for (const i of [0, 30, 80, 82, 175]) {
      const onSheet = traceMark(uv[i].clone().multiplyScalar(mm), uv, x)
      assert(x[i].distanceTo(onSheet) < 1e-7)
    }
  }
  assert.throws(() => traceMark(new Vector2(200, 0), grid(17), pose(17)), RangeError)
})

test('distinguish original material pairs from current ray intersections', () => {
  for (const step of [9, 17]) {
    const old = probe({ ...crane, simulate: fixed }, step)!
    const now = probe({ ...crane, simulate: pose, grid }, step)!
    const [a, b] = [old.worst.a, old.worst.b].map((p) => traceMark(p.uv, grid(step), pose(step)))
    assert(old.worst.delta < report.thicknessMm)
    assert(a.distanceTo(b) > report.thicknessMm)
    const order = now.stack.map((p) => p.f * (p.tip ? 2 : 1))
    if (step === 9) {
      assert.deepEqual(order, [1, 1, 1, 1, -1, -1])
      assert.equal(now.short.length, 0)
      assert(Math.abs(now.worst.delta - 0.255265265) < 1e-7)
      assert(Math.abs(a.distanceTo(b) - 0.478759303) < 1e-7)
    } else {
      assert.deepEqual(order, [1, 1, 2, 2, -2, -2, -1, -1])
      assert.equal(now.short.length, 0)
      assert.deepEqual(now.worst.edge, [])
      assert(Math.abs(now.worst.delta - 0.26999242) < 1e-7)
      assert(Math.abs(a.distanceTo(b) - 0.10506239) < 1e-7)
    }
  }
})
test('thick cuts account for normal direction, vertical and clipped side faces', () => {
  const a = new Vector3(),
    b = new Vector3(4, 0, 0),
    c = new Vector3(0, 4, 0)
  assert.deepEqual(slab(a, b, c, 1, 1, 0.2), { lo: -0.1, hi: 0.1 })
  assert.deepEqual(slab(a, c, b, 1, 1, 0.2), { lo: -0.1, hi: 0.1 })
  assert.equal(slab(a, b, c, 3, 3, 0.2), undefined)
  const tilted = slab(a, b, new Vector3(0, 4, 4), 1, 1, 0.2)!
  assert(Math.abs(tilted.hi - tilted.lo - 0.2 * Math.SQRT2) < 1e-10)
  const near = slab(a, b, new Vector3(0, 4, 4), 1, -0.025, 0.2)!
  assert(Math.abs(near.lo - 0.025) < 1e-10)
  assert(near.hi < 0.13)
  assert.deepEqual(slab(a, b, new Vector3(0, 0, 4), 1, 0.09, 0.2), { lo: 0, hi: 3 })
  assert.equal(slab(a, b, new Vector3(0, 0, 4), 1, 0.11, 0.2), undefined)
  assert.throws(() => slab(a, b, b, 1, 1, 0.2), RangeError)
})

test('nearby thickened faces still overlap beyond the two cleared centre rays', () => {
  for (const step of [9, 17]) {
    const { x, y } = probe({ ...crane, simulate: pose, grid }, step)!
    const d = report.thicknessMm
    const old = sectionMap(fixed(step), x, y, d)
    const map = sectionMap(pose(step), x, y, d)
    assert.equal(old.cells.length, 441)
    assert.deepEqual(
      [old.hit, old.covered, old.other],
      step === 9 ? [441, 441, 441] : [416, 441, 363],
    )
    assert.deepEqual([map.hit, map.covered, map.other], step === 9 ? [0, 441, 0] : [157, 329, 5])
    const centre = solidSection(pose(step), x, y, d)
    assert.equal(centre.overlaps.length, 0)
    assert(Math.abs(centre.closest!.gap - (step === 9 ? 0.18378747 : 0.15483367)) < 1e-7)
  }
})

test('shared-node sweep and independent positive-volume witnesses remain visible', () => {
  const moving = { ...crane, simulate: pose, grid }
  for (const row of report.adjusted) {
    assert.equal(row.rimUnknown, 0)
    if (row.step <= 10) assert.equal(row.rimFlags, 0)
    else assert(row.cornerBeyond > 0)
  }
  for (const step of [9, 17]) {
    const v = witness(moving, step, report.thicknessMm)!
    assert(!v.overlap && v.depth < 0)
    assert(Math.abs(v.distance - (step === 9 ? 0.1301821 : 0.20307099)) < 1e-7)
    const frame = pose(step)
    const r = fullSection(frame, report.thicknessMm)
    assert.deepEqual([r.deep, r.wide], step === 9 ? [63, 0] : [145, 6])
    assert(Math.abs(r.maxInset - (step === 9 ? 0.5125 : 1.095)) < 1e-5)
    assert.equal(r.independent, 0)
    assert.deepEqual([r.top.i, r.top.j], step === 9 ? [18, 91] : [53, 84])
    assert(r.sample)
    for (const id of [r.top.i, r.top.j]) {
      const [a, b, c] = triangles[id].ids.map((k) => frame[k])
      const extent: { lo: number; hi: number } = slab(
        a,
        b,
        c,
        r.sample.x,
        r.sample.y,
        report.thicknessMm,
      )!
      assert(extent.lo < r.sample.z && extent.hi > r.sample.z)
    }
    const pairs = whole(frame, report.thicknessMm)
    const make = (id: number) =>
      prism(
        triangles[id].ids.map((k) => frame[k]),
        report.thicknessMm,
      )
    for (const { i, j, depth } of pairs.filter((x) => x.depth > 0.2)) {
      const a = make(i),
        b = make(j)
      // Separate half-space feasibility test brackets every large SAT result.
      assert(insidePair(a, b, 0.98 * depth))
      assert(!insidePair(a, b, 1.02 * depth))
    }
  }
  // Two true interior overlaps in an earlier pass are now cleared.
  assert(!interior(moving, 8.375, 326, 256, [0.3, 0.6, 0.1], 0.071).overlap)
  assert(!interior(moving, 9, 317, 303, [0.3, 0.4, 0.3], 0.071).overlap)
})

test('prism inset distinguishes tangent, tilted, and rotated contacts', () => {
  const p = [new Vector3(), new Vector3(3, 0, 0), new Vector3(0, 4, 0)]
  const plate = prism(p, 0.2)
  const shifted = (h: number) =>
    prism(
      p.map((v) => v.clone().add(new Vector3(0, 0, h))),
      0.2,
    )
  assert.equal(inset(plate, shifted(0.2)), 0)
  assert.equal(inset(plate, shifted(0.21)), 0)
  assert.equal(inset(plate, shifted(0.19)), 1)
  assert.throws(() => prism([p[0], p[1], p[1]], 0.2))
  const q = [new Vector3(0.5, 0.4, -1), new Vector3(0.5, 2, 1), new Vector3(0.5, 0.7, 1)]
  const d = inset(plate, prism(q, 0.2))
  assert(d > 0.1)
  const rot = (points: Vector3[]) =>
    prism(
      points.map((v) =>
        v
          .clone()
          .applyAxisAngle(new Vector3(1, 2, 3).normalize(), 1.24)
          .add(new Vector3(10, 11, -90)),
      ),
      0.2,
    )
  assert(Math.abs(inset(rot(q), rot(p)) - d) < 1e-9)
  assert.equal(whole(pose(1), 0.071).length, 0)
})

test('step-end solid checks find no disconnected intersections and keep the creases visible', () => {
  for (let j = 2; j <= 18; j++) {
    const r = fullSection(pose(j), 0.071)
    assert.equal(r.independent, 0)
    if (j >= 6) assert(r.deep > 0 && r.sample)
  }
})

test('petal and bill groups keep their order across the whole measured window', () => {
  const lesson = { ...crane, simulate: pose, grid }
  assert.deepEqual(orderMap(lesson, 9), { covered: 441, complete: 441, wrong: 0 })
  assert.deepEqual(orderMap(lesson, 17), { covered: 322, complete: 303, wrong: 0 })
})

// Projected material coordinates of the interior witnesses. A change in
// triangulation alone must not be mistaken for separation of the same ink.
test('same material points separate at both old contacts, other pairs remain too close', () => {
  const pairs = [
    [9, -86.568989109, -6.918866079, -87.409202795, -8.944589846, 0.239801706],
    [17, 1.512529793, 26.334966291, 1.600555058, 37.081735191, 1.010837659],
    [9, -30.407456854, 32.025292437, -32.274219684, 30.139840557, 0.067430393],
    [17, -42.056105319, 33.398786344, -41.048861701, 31.329574056, 0.067440432],
  ]
  for (const [t, x1, y1, x2, y2, separation] of pairs) {
    const marks = [new Vector2(x1, y1), new Vector2(x2, y2)]
    const [a, b] = marks.map((m) => traceMark(m, grid(t), pose(t)))
    assert(marks[0].distanceTo(marks[1]) > 2)
    assert(Math.abs(a.distanceTo(b) - separation) < 1e-7)
  }
})
