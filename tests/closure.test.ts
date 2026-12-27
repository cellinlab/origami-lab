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
import { columns, crossY, stations, residual, extendKami } from '../src/physics/closure.ts'
import { foldAtMarks } from '../src/physics/relieve.ts'
import base from '../src/physics/relieve.json' with { type: 'json' }
import kami from '../src/physics/kami.json' with { type: 'json' }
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
