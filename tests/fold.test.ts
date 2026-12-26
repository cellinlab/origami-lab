import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { simulate } from '../src/models/crane/fold.ts'
import { H, material, mm, triangles } from '../src/models/crane/pattern.ts'
import { collisions, intersects } from './crossing.ts'
import { createHash } from 'node:crypto'

const flat = simulate(1)
const edges = new Map<string, number[]>()
for (const { ids } of triangles)
  ids.forEach((a, i) => {
    const b = ids[(i + 1) % 3],
      k = [Math.min(a, b), Math.max(a, b)].join(':')
    edges.set(k, [...(edges.get(k) ?? []), a, b])
  })
const area = (a: Vector3, b: Vector3, c: Vector3) =>
  b.clone().sub(a).cross(c.clone().sub(a)).length() / 2
test('one oriented square disk, opposite half-edges, single 600 mm perimeter', () => {
  assert.equal(material.length - edges.size + triangles.length, 1)
  let perimeter = 0
  const next = new Map<number, number>()
  for (const edge of edges.values()) {
    const [a, b, c, d] = edge
    if (edge.length === 2) {
      assert.ok(!next.has(a))
      next.set(a, b)
      perimeter += flat[a].distanceTo(flat[b])
      for (const i of edge)
        assert.ok(Math.abs(Math.abs(material[i].x) + Math.abs(material[i].y) - 2) < 1e-8)
    } else assert.deepEqual(edge, [a, b, b, a])
  }
  let v = [...next.keys()][0]
  const start = v
  do {
    const old = v
    v = next.get(old)!
    assert.ok(next.delete(old))
  } while (v !== start)
  assert.equal(next.size, 0)
  assert.ok(Math.abs(perimeter - 600) < 1e-8)
  for (const {
    ids: [a, b, c],
  } of triangles) {
    const cross = flat[b].clone().sub(flat[a]).cross(flat[c].clone().sub(flat[a]))
    assert.ok(cross.z > 1e-8)
  }
})

test('collision detector distinguishes through-cuts, tangencies and stacks', () => {
  const v = (x: number, y: number, z = 0) => new Vector3(x, y, z)
  const paper = [v(-1, 0), v(1, 0), v(0, 2)]
  assert.ok(intersects(paper, [v(0, 0.5, -1), v(0, 0.5, 1), v(0, 3)]))
  assert.ok(!intersects(paper, [v(0, 0.5, -1), v(0, 0.5), v(0, 3)]))
  assert.ok(!intersects(paper, paper))
  assert.ok(!intersects(paper, [v(0.9, 1, -1), v(0.9, 1, 1), v(0.9, 3)]))
})

test('every sample preserves metric, joins and area without transverse face crossings', () => {
  let edgeError = 0,
    areaError = 0,
    speed = 0,
    previous = flat
  const digest = createHash('sha256')
  const samples = new Set(Array.from({ length: 1701 }, (_, i) => (100 + i) / 100))
  for (const start of [8, 16])
    for (let k = 0; k <= 1000; k++) samples.add((1000 * start + k) / 1000)
  samples.add(8 + 1 / 3)
  for (const t of [...samples].sort((a, b) => a - b)) {
    const p = simulate(t, true)
    digest.update(
      p
        .map((v) =>
          v
            .toArray()
            .map((n) => Math.round(n * 1e6))
            .join(','),
        )
        .join(';') + '\n',
    )
    for (const [a, b] of edges.values())
      edgeError = Math.max(edgeError, Math.abs(p[a].distanceTo(p[b]) - flat[a].distanceTo(flat[b])))
    const size = triangles.reduce((sum, { ids: [a, b, c] }) => sum + area(p[a], p[b], p[c]), 0)
    areaError = Math.max(areaError, Math.abs(size - 22500))
    for (let j = 0; j < p.length; j++) speed = Math.max(speed, p[j].distanceTo(previous[j]))
    previous = p
    assert.deepEqual(collisions(p, triangles), [], 'transverse intersection at ' + t)
  }
  console.log({
    samples: samples.size,
    vertices: flat.length,
    triangles: triangles.length,
    edges: edges.size,
    edgeError,
    areaError,
    maxStepMm: speed,
    trajectory: digest.digest('hex'),
  })
  assert.ok(edgeError < 1e-7 && areaError < 1e-6 && speed < 25)
})

test('one-sided limits agree at every phase change', () => {
  for (const t of [...Array.from({ length: 16 }, (_, i) => i + 2), 8 + 1 / 3, 9.5, 16.2, 16.4]) {
    const a = simulate(t - 1e-8, true),
      b = simulate(t + 1e-8, true)
    assert.ok(a.every((v, i) => v.distanceTo(b[i]) < 1e-4))
  }
  assert.throws(() => simulate(NaN), RangeError)
  assert.throws(() => simulate(19), RangeError)
})

test('four original corners become the two wings, the tail and the bill', () => {
  const tip = (x: number, y: number, t: number) =>
    simulate(t)[material.findIndex((v) => v.x === x && v.y === y)]
  for (const [x, y] of [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ])
    assert.ok(tip(x, y, 6).distanceTo(new Vector3(0, -mm)) < 1e-7)
  assert.ok(Math.abs(tip(0, -2, 9).y - (1 + 2 * H) * mm) < 1e-7)
  assert.ok(Math.abs(tip(0, 2, 10).y - tip(0, -2, 9).y) < 1e-7)
  assert.ok(tip(2, 0, 14).x > 50 && tip(-2, 0, 14).y < 0)
  assert.ok(tip(0, -2, 18).z > 60 && tip(0, 2, 18).z < -60)
  assert.ok(tip(-2, 0, 18).x < -45 && tip(2, 0, 18).x > 55)
  assert.ok(
    tip(-2, 0, 18).y <
      Math.max(
        ...simulate(18)
          .filter((v) => v.x < 0)
          .map((v) => v.y),
      ) -
        6,
  )
})

test('precreases actually close the correct opposite corners and preserve their mountain/valley signs', () => {
  const tip = (x: number, y: number, t: number) =>
    simulate(t)[material.findIndex((v) => v.x === x && v.y === y)]
  assert.ok(tip(0, 2, 1.5).distanceTo(tip(0, -2, 1.5)) < 1e-8)
  assert.ok(tip(-2, 0, 2.5).distanceTo(tip(2, 0, 2.5)) < 1e-8)
  assert.ok(tip(0, 2, 1.25).z > 100 && tip(-2, 0, 2.25).z > 100)
  assert.ok(tip(0, 2, 3.625).distanceTo(tip(2, 0, 3.625)) < 1e-8)
  assert.ok(tip(0, -2, 4.375).distanceTo(tip(2, 0, 4.375)) < 1e-8)
  assert.ok(tip(0, 2, 3.4375).z > 70 && tip(0, -2, 4.1875).z > 70)
})

test('the display and seam-check evaluator agree, including in reverse order', () => {
  for (const t of [18, 17.432, 16.54, 14.5, 13.35, 10.42, 9.875, 8.655, 6.5, 5.325, 3.912, 1]) {
    const strict = simulate(t, true)
    assert.ok(simulate(t).every((p, i) => p.distanceTo(strict[i]) < 1e-7))
  }
})
