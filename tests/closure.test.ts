import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { decodePetal, retained } from '../src/physics/petal.ts'
import { compressionAt, decodeKami } from '../src/physics/kami.ts'
import { chartPose } from '../src/physics/square.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { triangles } from '../src/models/crane/pattern.ts'
import { layerOffset } from '../src/models/crane/layers.ts'
import {
  section,
  sideError,
  columns,
  crossY,
  stations,
  residual,
  extendKami,
} from '../src/physics/closure.ts'
import { foldAtMarks } from '../src/physics/relieve.ts'
import base from '../src/physics/relieve.json' with { type: 'json' }
import kami from '../src/physics/kami.json' with { type: 'json' }
import reach from '../src/physics/reach.json' with { type: 'json' }
import arrival from '../src/physics/reachRays.json' with { type: 'json' }
import scan from '../src/physics/turnRays.json' with { type: 'json' }
import turn from '../src/physics/turn.json' with { type: 'json' }
import feed from '../src/physics/infeed.json' with { type: 'json' }
import report from '../src/physics/closure.json' with { type: 'json' }

function read(name: string, hash: string) {
  const buf = readFileSync('public/physics/' + name + '.bin')
  assert.equal(createHash('sha256').update(buf).digest('hex'), hash)
  return Uint8Array.from(gunzipSync(buf)).buffer
}
const path = decodeKami(
  decodePetal(
    retained(read('petal', base.hash), read('retained', base.tail)),
    read('gather', base.gather),
    read('relieve', kami.relief),
  ),
  read('kami', kami.hash),
)
const data = read('closure', report.hash),
  full = extendKami(path, data)
const start = path.count,
  end = full.count

test('join exactly at 510 without skipping the existing 72 µm compression corrections', () => {
  assert.equal(report.parent, kami.hash)
  assert.equal(start, 510)
  assert.equal(end, 534)
  assert.equal(end, report.count)
  assert.equal(report.spans, end - start)
  assert.deepEqual(full.labels.slice(0, start + 1), path.labels)
  for (let k = 0; k <= end; k++) assert.equal(full.tick(full.labels[k]), k)
  for (const i of [0, 221.4818, 479])
    assert.deepEqual(full.points(full.tick(i)), path.points(path.tick(i)))
  const corrupt = data.slice(0)
  new Int32Array(corrupt, 16)[28]++
  assert.throws(() => extendKami(path, corrupt), /seam/)
  assert.throws(() => extendKami(path, data.slice(0, -4)), /dimensions/)
  assert.throws(() => columns(full, 509.99, start))
  const trial = full.poles(end)
  trial[10] = 1e8
  assert.notEqual(full.poles(end)[10], 1e8)
})
test('straight interpolation between accepted endpoints would overcompress the reverse skin', () => {
  const s = 150 / 1344
  const mark = new Vector3((-1309 * s) / Math.SQRT2, (1311 * s - 150) / Math.SQRT2, 0)
  const a = full.poles(start),
    b = full.poles(end)
  const cut = chartPose(
    a.map((v, i) => (v + b[i]) / 2),
    112,
    0,
    0,
    0.072,
  )
  for (const h of [1e-3, 1e-4, 1e-5]) {
    const compress = (pose: ReturnType<typeof chartPose>) => compressionAt(pose, -0.036, h, mark)
    assert.ok(compress(cut) > 0.02049 && compress(cut) < 0.02051)
    assert.ok(Math.abs(compress(full.at((start + 12) / end)) - 0.01889712) < 1e-6)
    for (const k of [start, end]) assert.ok(compress(full.at(k / end)) < 0.02)
  }
})
test('all four rays cross four distinct tutorial regions at the ideal end of step 9', () => {
  const points = simulate(9, true)
  for (const x of stations) {
    const hits = triangles.flatMap(({ ids, face }, k) => {
      const [a, b, c] = ids.map((i) => points[i])
      const d = (u: Vector3, v: Vector3) => (u.x + x) * (v.y - crossY) - (u.y - crossY) * (v.x + x)
      const w = [d(b, c), d(c, a), d(a, b)],
        t = w.reduce((x, y) => x + y)
      if (!w.every((v) => v / t > 1e-6)) return []
      return [[layerOffset(k, 9) * Math.sign(t), face.s, face.f, face.facet]]
    })
    assert.deepEqual(
      hits.sort((a, b) => b[0] - a[0]),
      [
        [26, -1, 1, 3],
        [25, -1, 1, 4],
        [-1, -1, -1, 4],
        [-4, -1, -1, 1],
      ],
    )
  }
})
test('count a rim crossing separately and retain the two incomplete columns', () => {
  const middle = [21, 20, 30, 31, 41, 40],
    all = [10, 11, ...middle]
  for (const t of [
    ...Array.from({ length: 97 }, (_, i) => i / 4),
    5.31867,
    5.31868,
    7.06772,
    7.06773,
  ]) {
    const rows = columns(full, start + t, start)
    const rim = t > 5.3186747 && t < 7.06772204
    const top = t > 7.06772204
    assert.deepEqual(
      rows.map((r) => r.hits.map((h) => h.label)),
      [[41, 40], middle, top ? all : rim ? [12, 11, ...middle] : middle, all],
    )
    assert.deepEqual(
      rows.map((r) => r.count),
      [1, 3, top ? 4 : 3, 4],
    )
    assert.equal(rows[2].rim, rim)
  }
})
test('measure improvement and loss of local bend against the same material points', () => {
  const frames = [start, end].map((k) => ({
    ...residual(full, k),
    angles: foldAtMarks(full.at(k / end)).map((x) => x.angle),
  }))
  assert.deepEqual(frames, report.markers)
  for (const id of ['tip', 'side', 'hub', 'neck', 'back'] as const)
    assert.ok(frames[1][id] < frames[0][id])
  assert.ok(frames[1].side > 23 && frames[1].tip > 31 && frames[1].hub > 31)
  assert.ok(frames[1].angles.every((v, i) => v < frames[0].angles[i] && v > 153))
})

const extra = read('infeed', feed.hash)
const fed = extendKami(full, extra)
test('join the additional intact path at 534 and account for the hub recovery tradeoff', () => {
  assert.equal(feed.parent, report.hash)
  assert.equal(feed.count, fed.count)
  assert.equal(fed.count, end + feed.spans)
  assert.deepEqual(fed.labels.slice(0, end + 1), full.labels)
  assert.deepEqual(fed.poles(end), full.poles(end))
  assert.throws(() => extendKami(path, extra), /dimensions/)
  const corrupt = extra.slice(0)
  new Int32Array(corrupt, 16)[72]++
  assert.throws(() => extendKami(full, corrupt), /seam/)
  const marks = [end, end + 36, end + 62, fed.count]
  assert.deepEqual(
    marks.map((k) => ({
      ...residual(fed, k),
      angles: foldAtMarks(fed.at(k / fed.count)).map((x) => x.angle),
    })),
    feed.markers,
  )
  const [first, mid, recovery, last] = feed.markers
  for (const id of ['tip', 'side', 'hub', 'neck', 'back'] as const) assert.ok(last[id] < first[id])
  assert.ok(mid.hub > first.hub && last.tip > mid.tip)
  assert.ok(last.angles.every((theta, i) => theta < first.angles[i]))
  const [a, b, c, d] = marks.map((k) => sideError(fed, k))
  assert.ok(b < a && c > a && c - a < 0.084 && d < a && recovery.side > last.side)
  assert.ok(last.hub > 30 && last.tip > 30 && last.side > 21)
})

test('distinguish the two skins at the second rim crossing and retain the missing column', () => {
  const middle = [21, 20, 30, 31, 41, 40],
    all = [10, 11, ...middle]
  for (const t of [
    ...Array.from({ length: feed.spans * 4 + 1 }, (_, i) => i / 4),
    33.92327,
    33.92328,
    34.62791,
    34.62792,
  ]) {
    const k = end + t
    assert.equal(fed.tick(fed.labels[end] + t), k)
    const rows = columns(fed, k, start)
    const rim = t > 33.92327644 && t < 34.62791559,
      top = t > 34.62791559
    assert.deepEqual(
      rows.map((row) => row.hits.map((hit) => hit.label)),
      [[41, 40], top ? all : rim ? [12, 11, ...middle] : middle, all, all],
    )
    assert.deepEqual(
      rows.map((row) => row.count),
      [1, top ? 4 : 3, 4, 4],
    )
    assert.equal(rows[1].rim, rim)
  }
})

test('cutting the entire moving strip independently recovers the depths of the four material rays', () => {
  for (let k = start; k <= fed.count; k += 0.5) {
    const { contours, edge, bend } = section(fed, k)
    assert.ok(bend > 5.9 && bend < 7.6)
    assert.ok(edge[0][0] < edge[1][0])
    for (const row of columns(fed, k, start)) {
      const x = -row.x
      const z = contours
        .flatMap(([a, b, c, d]) => (a > x === c > x ? [] : [b + ((d - b) * (x - a)) / (c - a)]))
        .sort((a, b) => b - a)
      assert.equal(z.length, row.hits.length)
      row.hits.forEach((hit, i) => assert.ok(Math.abs(z[i] - hit.z) < 1e-8))
    }
  }
  const final = section(fed, fed.count)
  assert.ok(Math.abs(final.edge[0][0] + 11.031428) < 1e-6)
  assert.ok(Math.abs(final.bend - 6.076831) < 1e-6)
})

const bundle = read('turn', turn.hash)
const turned = extendKami(fed, bundle)
test('extend the same sheet through the inside turn, including the wing and anchor errors', () => {
  assert.equal(turn.parent, feed.hash)
  assert.equal(turn.count, turned.count)
  assert.equal(turn.spans, 76)
  assert.equal(turned.count, fed.count + turn.spans)
  assert.deepEqual(turned.poles(fed.count), fed.poles(fed.count))
  const bad = bundle.slice(0)
  new Int32Array(bad, 16)[128]++
  assert.throws(() => extendKami(fed, bad), /seam/)
  const marks = [fed.count, fed.count + 51, turned.count]
  assert.deepEqual(
    marks.map((k) => ({
      ...residual(turned, k),
      angles: foldAtMarks(turned.at(k / turned.count)).map((x) => x.angle),
    })),
    turn.markers,
  )
  const [first, high, last] = turn.markers
  assert.ok(high.tip > last.tip && last.tip > first.tip && last.neck > first.neck)
  assert.ok(last.hub < first.hub && last.side < first.side && last.back < first.back)
  assert.ok(sideError(turned, turned.count) < sideError(fed, fed.count))
  assert.ok(last.angles.every((angle, i) => angle < first.angles[i]))
  const final = section(turned, turned.count)
  assert.ok(
    Math.abs(final.bend - 2.632) < 0.0001 && Math.abs(final.edge[0][0] + 10.594989) < 0.0001,
  )
})
test('a positive-skin peak between acceptable endpoints is suppressed by the first inserted knot', () => {
  const a = 0.002,
    b = 55.7104
  const mark = new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)
  const p = turned.poles(fed.count),
    q = turned.poles(fed.count + 2)
  const direct = chartPose(
    p.map((v, i) => (v + q[i]) / 2),
    112,
    0,
    0,
    0.072,
  )
  for (const step of [1e-3, 1e-4, 1e-5]) {
    const check = (state: ReturnType<typeof chartPose>) => compressionAt(state, 0.036, step, mark)
    assert.ok(Math.abs(check(direct) - 0.0200917514) < 1e-6)
    for (const [i, target] of [0.019709818, 0.019804384, 0.019676524].entries())
      assert.ok(Math.abs(check(turned.at((fed.count + i) / turned.count)) - target) < 1e-6)
  }
})
test('resolve both skins and material transitions even when a ray crosses the same leaf twice', () => {
  const mid = [21, 20, 30, 31, 41, 40],
    all = [10, 11, ...mid]
  const ids = [[41, 40], [21, 21, 41, 40], [21, 20, 20, 21, 41, 40], [21, 20, 20, 31, 41, 40], mid]
  const passes = [[4], [-2, 4], [2, 2, 4], [2, -3, 4], [2, 3, 4]]
  const times = scan.bands[0].events.map((e) => Number(e[0]))
  assert.equal(times.length, 4)
  assert.deepEqual(
    scan.bands[0].events.map((e) => e[1]),
    ids.slice(1),
  )
  assert.ok(scan.bands.slice(1).every((b) => b.events.length === 0))
  for (const t of [
    ...Array.from({ length: turn.spans * 4 + 1 }, (_, i) => i / 4),
    ...times.flatMap((t) => [t - 1e-5, t + 1e-5]),
  ]) {
    const k = fed.count + t
    const rows = columns(turned, k, start)
    const j = times.filter((v) => t > v).length
    assert.deepEqual(
      rows.map((r) => r.hits.map((h) => h.label)),
      [ids[j], all, all, all],
    )
    assert.deepEqual(rows[0].passes, passes[j])
    assert.deepEqual(
      rows.map((r) => r.count),
      [[1, 1, 2, 2, 3][j], 4, 4, 4],
    )
    const { contours } = section(turned, k)
    for (const row of rows) {
      const x = -row.x
      const z = contours
        .flatMap(([a, b, c, d]) => (a > x === c > x ? [] : [b + ((d - b) * (x - a)) / (c - a)]))
        .sort((a, b) => b - a)
      assert.equal(z.length, row.hits.length)
      row.hits.forEach((hit, i) => assert.ok(Math.abs(z[i] - hit.z) < 1e-8))
    }
  }
})

test('the moving rim separates the entire three- and four-region intervals in the cut', () => {
  for (let i = 0; i <= 340; i++) {
    const { contours, edge } = section(turned, start + i / 2)
    const outside = stations[3],
      front = -edge[0][0],
      rear = -edge[1][0]
    assert.ok(outside > front && rear > 9.5 && front - rear > 0.052 && front - rear < 0.066)
    if (i === 0) assert.ok(Math.abs(outside - front - 1.104538) < 1e-6)
    if (i === 340) assert.ok(Math.abs(outside - front - 5.935011) < 1e-6)
    // Reconstruct ray depths from the entire strip, independently of
    // labels. A ray in the bevel still has 8 hits, but enters on the rim.
    const lower = i >= 339 ? 3.17 : 9.5
    for (const [left, right, count] of [
      [lower, rear, 6],
      [rear, front, 8],
      [front, outside, 8],
    ]) {
      for (const u of [0.0001, 0.25, 0.5, 0.75, 0.9999]) {
        const x = -(left + (right - left) * u)
        const z = contours
          .flatMap(([a, b, c, d]) => (a > x === c > x ? [] : [b + ((d - b) * (x - a)) / (c - a)]))
          .sort((a, b) => b - a)
        assert.equal(z.length, count)
        if (left === rear) {
          assert.ok(
            z[0] >= Math.min(edge[0][1], edge[1][1]) - 1e-6 &&
              z[0] <= Math.max(edge[0][1], edge[1][1]) + 1e-6,
          )
        }
      }
    }
  }
})

const approachData = read('reach', reach.hash)
const reached = extendKami(turned, approachData)
test('the new approach and squeeze keep the original net and account for marker drift', () => {
  assert.equal(reach.parent, turn.hash)
  assert.equal(reached.count, 760)
  assert.equal(reached.count, reach.count)
  assert.equal(reached.count - turned.count, reach.spans)
  assert.deepEqual(reached.poles(680), turned.poles(680))
  assert.throws(() => extendKami(fed, approachData), /dimensions/)
  const bad = approachData.slice(0)
  new Int32Array(bad, 16)[74]++
  assert.throws(() => extendKami(turned, bad), /seam/)
  assert.deepEqual(
    [680, 730, 760].map((k) => ({
      ...residual(reached, k),
      angles: foldAtMarks(reached.at(k / reached.count)).map((v) => v.angle),
    })),
    reach.markers,
  )
  const [base, high, end] = reach.markers
  assert.ok(end.tip > base.tip && end.tip < high.tip && end.hub > base.hub && end.hub < high.hub)
  assert.ok(
    end.neck < base.neck && end.back < base.back && end.angles.every((v, i) => v > base.angles[i]),
  )
  assert.ok(sideError(reached, 760) < 30.21 && sideError(reached, 680) > 33.6)
})

test('the cut edge arrives before both skins, with no material swap at the other three rays', () => {
  const [rim, face] = arrival.bands[0].events.map((e) => Number(e[0]))
  assert.ok(Math.abs(rim - 48.03041555) < 1e-6 && Math.abs(face - 48.43685864) < 1e-6)
  assert.deepEqual(
    arrival.bands.map((b) => b.events.length),
    [2, 0, 0, 0],
  )
  const inner = [21, 20, 30, 31, 41, 40],
    full = [10, 11, ...inner],
    bevel = [12, 11, ...inner]
  assert.deepEqual(
    arrival.bands[0].events.map((e) => e[1]),
    [bevel, full],
  )
  for (const t of [
    ...Array.from({ length: 321 }, (_, i) => i / 4),
    rim - 1e-5,
    rim + 1e-5,
    face - 1e-5,
    face + 1e-5,
    48.234,
  ]) {
    const k = 680 + t
    const rows = columns(reached, k, start)
    const first = t < rim ? inner : t < face ? bevel : full
    assert.deepEqual(
      rows.map((r) => r.hits.map((h) => h.label)),
      [first, full, full, full],
    )
    assert.equal(rows[0].rim, first === bevel)
    assert.equal(rows[0].count, first === full ? 4 : 3)
    const { edge, contours } = section(reached, k)
    assert.equal(-edge[0][0] < 3.17, first === full)
    assert.equal(-edge[1][0] < 3.17, first !== inner)
    for (const row of rows) {
      const x = -row.x
      const z = contours
        .flatMap(([a, b, c, d]) => (a > x === c > x ? [] : [b + ((d - b) * (x - a)) / (c - a)]))
        .sort((a, b) => b - a)
      assert.equal(z.length, row.hits.length)
      row.hits.forEach((hit, i) => assert.ok(Math.abs(z[i] - hit.z) < 1e-8))
      if (row.count === 4) {
        assert.equal(row.gaps.length, 3)
        row.gaps.forEach((g, i) =>
          assert.ok(g > 0 && Math.abs(z[2 * i + 1] - z[2 * i + 2] - g) < 1e-8),
        )
      } else assert.deepEqual(row.gaps, [])
    }
  }
})

test('the four plies still have millimetres of air between them', () => {
  const { edge, bend } = section(reached, reached.count)
  assert.ok(Math.abs(edge[0][0] + 2.8602677) < 1e-6)
  assert.ok(bend > 2.74 && bend < 2.75)
  const at = (k: number) => columns(reached, k, start)[0].gaps
  const final = at(760)
  ;[12.367003, 2.862373, 0.410973].forEach((target, i) =>
    assert.ok(Math.abs(final[i] - target) < 1e-6),
  )
  assert.ok(at(730)[0] > final[0])
})

import squeeze from '../src/physics/squeeze.json' with { type: 'json' }
const pressed = extendKami(reached, read('squeeze', squeeze.hash))
test('closing the stack keeps the old end pose and all four material sectors', () => {
  assert.equal(squeeze.parent, reach.hash)
  assert.equal(pressed.count, 817)
  assert.equal(pressed.count - reached.count, squeeze.spans)
  assert.deepEqual(pressed.poles(760), reached.poles(760))
  for (let k = 760; k <= pressed.count; k += 0.25) {
    const rows = columns(pressed, k, start)
    for (const row of rows) {
      assert.deepEqual(
        row.hits.map((h) => h.label),
        [10, 11, 21, 20, 30, 31, 41, 40],
      )
      assert.ok(row.gaps.every((g) => g > 0))
    }
    const cut = section(pressed, k)
    assert.ok(cut.edge[0][0] > -3.17 && cut.edge[1][0] < 0)
    assert.ok(cut.edge[1][0] > cut.edge[0][0])
  }
})
test('the rim can pass the bend without bringing every pair of plies closer', () => {
  const [a, b] = [760, 817].map((k) => columns(pressed, k, start))
  const { edge, bend } = section(pressed, 817)
  assert.ok(Math.abs(bend - 2.456232) < 1e-6 && -edge[0][0] < bend)
  assert.ok(Math.abs(b[0].gaps[0] - 5.936) < 0.001)
  assert.ok(b[0].gaps[1] > a[0].gaps[1])
  assert.ok(sideError(pressed, 817) < 28)
  assert.ok(residual(pressed, 817).hub > residual(pressed, 760).hub)
  const q = section(pressed, 785)
  assert.ok(-q.edge[0][0] < q.bend - 0.3)
})

import settle from '../src/physics/settle.json' with { type: 'json' }
import { gapAreas } from '../src/physics/closure.ts'
const settled = extendKami(pressed, read('settle', settle.hash))
test('the resumed motion keeps all four original regions and reduces the area between skins', () => {
  assert.equal(settle.parent, squeeze.hash)
  assert.equal(settled.count, 845)
  assert.equal(settled.count - pressed.count, settle.spans)
  assert.deepEqual(settled.poles(817), pressed.poles(817))
  let last = Infinity
  for (let j = 0; j <= settle.spans * 4; j++) {
    const k = 817 + j / 4
    for (const row of columns(settled, k, start)) {
      assert.deepEqual(
        row.hits.map((h) => h.label),
        [10, 11, 21, 20, 30, 31, 41, 40],
      )
      assert.ok(row.gaps.every((v) => v > 0))
    }
    const area = gapAreas(section(settled, k).contours).reduce((a, b) => a + b)
    assert.ok(area < last)
    last = area
  }
  assert.ok(Math.abs(last - 92.59622942) < 1e-7)
  const [before, after] = [817, 845].map((k) => gapAreas(section(settled, k).contours))
  assert.ok(before[0] > after[0] && before[1] > after[1] && before[2] < after[2])
  assert.ok(sideError(settled, 845) < 26.61)
  for (const id of ['tip', 'side', 'hub'] as const)
    assert.ok(residual(settled, 845)[id] < residual(pressed, 817)[id])
})
test('area integration handles sloping, split, reversed and incomplete sections', () => {
  const lines = Array.from({ length: 8 }, (_, i) => [
    [-24, 9 - i, -10, 9 - i],
    [0, 9 - i, -10, 9 - i],
  ]).flat()
  lines[2][1] += 0.7
  const areas = gapAreas(lines)
  assert.ok(Math.abs(areas[0] - 13.36 - 0.025 * 6.53 ** 2) < 1e-9)
  for (const area of areas.slice(1)) assert.ok(Math.abs(area - 13.36) < 1e-9)
  assert.throws(() => gapAreas(lines.slice(1)), /incomplete/)
})

import nest from '../src/physics/nest.json' with { type: 'json' }
import { gapProfile } from '../src/physics/closure.ts'
test('all three air areas fall together, including the bulge between registration lines', () => {
  const path = extendKami(settled, read('nest', nest.hash))
  assert.equal(nest.parent, settle.hash)
  assert.equal(path.count, 873)
  assert.equal(path.count - settled.count, nest.spans)
  assert.deepEqual(path.poles(845), settled.poles(845))
  let last = [Infinity, Infinity, Infinity]
  for (let i = 0; i <= 4 * nest.spans; i++) {
    const k = settled.count + i / 4
    const { areas, profile, peaks } = gapProfile(section(path, k).contours)
    assert.ok(areas.every((v, j) => v < last[j]))
    assert.ok(profile.every(({ gaps }) => gaps.every((g) => g > 0)))
    const rays = columns(path, k, start)
    for (const row of rays)
      assert.deepEqual(
        row.hits.map((h) => h.label),
        [10, 11, 21, 20, 30, 31, 41, 40],
      )
    assert.ok(peaks[2].gaps[2] > Math.max(...rays.map((x) => x.gaps[2])))
    if (k === 873) {
      assert.ok(Math.abs(peaks[2].distance - 7.995908) < 1e-6)
      assert.ok(Math.abs(peaks[2].gaps[2] - 1.294092) < 1e-6)
    }
    last = areas
  }
  assert.ok(Math.abs(last.reduce((a, b) => a + b) - 67.53070494) < 1e-7)
  assert.ok(sideError(path, 873) < 25.562)
  for (const id of ['tip', 'side', 'hub', 'back'] as const)
    assert.ok(nest.markers[1][id] < nest.markers[0][id])
  assert.ok(nest.markers[1].neck > nest.markers[0].neck)
})

import corrected from '../src/physics/recover.json' with { type: 'json' }
import { diagonal } from '../src/physics/closure.ts'
test('registration recovers at both tips while all three integrated gaps decrease', () => {
  const nested = extendKami(settled, read('nest', nest.hash))
  const p = extendKami(nested, read('recover', corrected.hash))
  assert.equal(corrected.parent, nest.hash)
  assert.equal(p.count, 892)
  assert.equal(p.count - nested.count, corrected.spans)
  assert.deepEqual(p.poles(873), nested.poles(873))
  for (const id of ['tip', 'side', 'hub', 'back', 'neck'] as const)
    assert.ok(residual(p, p.count)[id] < residual(p, nested.count)[id])
  assert.ok(sideError(p, p.count) < 25.265)
  let last = [Infinity, Infinity, Infinity]
  for (let k = nested.count; k <= p.count; k += 0.25) {
    const { areas, profile } = gapProfile(section(p, k).contours)
    assert.ok(areas.every((a, i) => a < last[i]))
    assert.ok(profile.every((v) => v.gaps.every((g) => g > 0)))
    for (const row of columns(p, k, start))
      assert.deepEqual(
        row.hits.map((h) => h.label),
        [10, 11, 21, 20, 30, 31, 41, 40],
      )
    last = areas
  }
  assert.ok(Math.abs(last.reduce((a, b) => a + b) - 59.006136425) < 1e-7)
  assert.ok(columns(p, p.count, start)[0].gaps[2] > columns(p, nested.count, start)[0].gaps[2])
  for (let k = p.count - 5; k <= p.count; k += 1 / 64) assert.ok(diagonal(p, k).current > 1.4)
  assert.ok(diagonal(p, 888).rejected > 0)
  assert.ok(diagonal(p, 889).rejected < 0)
  assert.ok(Math.abs(diagonal(p, p.count).rejected + 7.85698) < 1e-5)
  assert.throws(() => diagonal(p, 885))
})
