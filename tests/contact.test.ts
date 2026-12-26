import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { crane } from '../src/models/crane/index.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { beakSide, reliefSide, triangles } from '../src/models/crane/pattern.ts'
import { layerOffset } from '../src/models/crane/layers.ts'
import { contactCheck, hingeCheck } from './contact.ts'

test('contacts agree with entry, exit, packet order and folded edges', () => {
  // Include each flat contact and each change of stacking group, even
  // when it does not fall on the regular grid.
  const times = new Set([
    ...Array.from({ length: 341 }, (_, i) => 1 + i / 20),
    3.625,
    4.375,
    8 + 1 / 6,
    8 + 1 / 3,
    8 + 2 / 3,
    9.125,
    9.375,
  ])
  let overlaps = 0,
    free = 0,
    hinges = 0
  for (const t of times) {
    const limits = [t - 0.005, t + 0.005].filter((u) => u >= 1 && u <= 18)
    const pairs = contactCheck(triangles, simulate, layerOffset, t, limits)
    const pose = simulate(t, true)
    const edges = hingeCheck(triangles, pose, (i) => layerOffset(i, t))
    overlaps += pairs.contacts
    free += pairs.separations
    hinges += edges.checks
    assert.deepEqual(pairs.errors.slice(0, 5), [], 'wrong stack at ' + t)
    assert.deepEqual(edges.errors.slice(0, 5), [], 'trapped sheet at ' + t)
    if (t === 8 || t === 9 || t === 16.2 || t === 17) {
      assert.ok(pairs.contacts > 0 && pairs.separations > 0 && edges.checks > 0)
    }
    // The viewer must use the same order from either side of each face.
    for (const [
      i,
      {
        ids: [a, b, c],
      },
    ] of triangles.entries()) {
      const n = pose[b].clone().sub(pose[a]).cross(pose[c].clone().sub(pose[a])).normalize()
      for (const eye of [n, n.clone().negate(), new Vector3(0.4, 0.6, -0.5).normalize()]) {
        const [, z] = crane.surface(i, t, eye, n)
        assert.equal(z, layerOffset(i, t) * Math.sign(n.dot(eye)))
      }
    }
  }
  console.log({ contactSamples: times.size, overlaps, free, hinges })
})

test('a stale front-facing rank fails on the folded packet before the petal lift', () => {
  // Reproduce the original draw rule at the start of step 9.
  const p = simulate(8)
  const stale = triangles.map(({ ids: [a, b, c], face: { f, facet } }) => {
    const n = p[b].clone().sub(p[a]).cross(p[c].clone().sub(p[a]))
    return Math.sign(n.z) * f * (1 + [4, 4, 4, 1, 0][facet] * 0.13)
  })
  const result = contactCheck(
    triangles,
    simulate,
    (i, t) => (t === 8 ? stale[i] : layerOffset(i, t)),
    8,
    [8.005],
  )
  assert.ok(
    result.errors.some(
      ({ i, j, reason }) =>
        reason === 'stack swapped while touching' &&
        [triangles[i].face.facet, triangles[j].face.facet].sort().join() === '2,3',
    ),
  )
})

test('a triangular pocket cannot enclose an unbroken sheet across its hinge', () => {
  const p = [
    [0, 0],
    [2, 0],
    [1, 2],
    [1, 2],
    [0, -1],
    [2, -1],
    [1, 1],
  ].map(([x, y]) => new Vector3(x, y, 0))
  const tris = [
    [0, 1, 2],
    [1, 0, 3],
    [4, 5, 6],
  ].map((ids) => ({ ids }))
  assert.deepEqual(hingeCheck(tris, p, (i) => [3, -2, 1][i]).errors, [])
  assert.equal(hingeCheck(tris, p, (i) => [3, -1, 2][i]).errors.length, 1)
})

test('coincident pockets may nest, but their leaves cannot alternate', () => {
  const p = [
    [0, 0],
    [2, 0],
    [1, 2],
    [1, 2],
    [0, 0],
    [2, 0],
    [1, 1],
    [1, 1],
  ].map(([x, y]) => new Vector3(x, y, 0))
  const tris = [
    [0, 1, 2],
    [1, 0, 3],
    [4, 5, 6],
    [5, 4, 7],
  ].map((ids) => ({ ids }))
  assert.deepEqual(hingeCheck(tris, p, (i) => [4, -1, 3, -2][i]).errors, [])
  assert.ok(hingeCheck(tris, p, (i) => [4, -2, 3, -1][i]).errors.length > 0)
})

test('a crossing exactly along a seam is caught even if neither adjacent triangle straddles', () => {
  const p = [
    [0, 0, 0],
    [2, 0, 0],
    [1, 0, 1],
    [1, 0, -1],
    [0, -1, 0],
    [2, -1, 0],
    [1, 1, 0],
  ].map(([x, y, z]) => new Vector3(x, y, z))
  const tris = [
    [0, 1, 2],
    [1, 0, 3],
    [4, 5, 6],
  ].map((ids) => ({ ids }))
  assert.equal(hingeCheck(tris, p, () => 1).errors.length, 1)
  p[3].set(1, 1, 1)
  assert.deepEqual(hingeCheck(tris, p, () => 1).errors, [])
})

test('17: the same beak outline goes from outside the neck to between its leaves', () => {
  const ranks = (t: number) => {
    const p = simulate(t)
    const front: number[] = [],
      back: number[] = [],
      tip: number[] = []
    for (const [
      i,
      {
        face,
        ids: [a, b, c],
      },
    ] of triangles.entries()) {
      if (face.facet < 3 || face.s > 0) continue
      const n = p[b].clone().sub(p[a]).cross(p[c].clone().sub(p[a])).normalize()
      const z = crane.surface(i, t, new Vector3(0, 0, 1), n)[1]
      if (face.points.some(({ local }) => beakSide(local) > 1e-8)) tip.push(z)
      else if (face.points.some(({ local }) => reliefSide(local) > 1e-8))
        (face.f > 0 ? front : back).push(z)
    }
    assert.ok(front.length && back.length && tip.length)
    return { front, back, tip }
  }
  const outside = ranks(16.2),
    inside = ranks(17)
  assert.ok(Math.min(...outside.tip) > Math.max(...outside.front))
  assert.ok(Math.max(...inside.tip) < Math.min(...inside.front))
  assert.ok(Math.min(...inside.tip) > Math.max(...inside.back))
})
