import { crane } from '../src/models/crane/index.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { beakStart, simulate } from '../src/models/crane/fold.ts'
import { bill, copies, H, material, mm, reliefSide, beakSide } from '../src/models/crane/pattern.ts'

const id = (x: number, y: number) =>
  material.findIndex((v) => Math.abs(v.x - x) + Math.abs(v.y - y) < 1e-8)
const close = (a: Vector3, b: Vector3) => assert.ok(a.distanceTo(b) < 1e-7)
const same = (a: number, b: number) => {
  const target = simulate(b)
  simulate(a).forEach((p, i) => close(p, target[i]))
}

test('9 and 10: undo the side folds fully, then lift only one corner through the pocket', () => {
  same(6, 8 + 1 / 3)
  same(9, 9.5)
  for (const [f, start, end] of [
    [1, 8 + 1 / 3, 9],
    [-1, 9.5, 10],
  ]) {
    const base = simulate(start),
      w = id(0, -2 * f)
    const fixed = new Set(
      copies
        .filter(({ face }) => face.f !== f || face.facet === 0 || face.facet === 4)
        .map(({ vertex }) => vertex),
    )
    const left = id(-1, -f),
      right = id(1, -f)
    let height = base[w].y,
      width = base[right].x
    for (let i = 1; i <= 100; i++) {
      const p = simulate(start + ((end - start) * i) / 100)
      for (const k of fixed) close(p[k], base[k])
      for (const k of [id(0, 2 * f), id(-2, 0), id(2, 0)]) close(p[k], base[k])
      const a = p[left],
        b = p[right]
      close(a, new Vector3(-b.x, b.y, b.z))
      assert.ok(p[w].y > height && b.x < width && b.x >= -1e-7)
      if (i < 100) assert.ok(p[w].z * f > 0 && b.z * f > 0)
      height = p[w].y
      width = b.x
    }
    close(simulate(end)[right], new Vector3(0, H * mm))
    close(simulate(end)[w], new Vector3(0, (1 + 2 * H) * mm))
  }
})

test('17: precrease on a raised, straight neck, then reverse just the tip', () => {
  const base = simulate(16),
    w = id(-2, 0)
  same(16, beakStart)
  const pivot = copies.find(
    ({ face, point: { local: p } }) =>
      face.s < 0 && face.facet >= 3 && Math.abs(p.x) + Math.abs(p.y + 1 - bill) < 1e-8,
  )!.vertex
  const root = base[pivot]
  const axis = base[w].clone().sub(root).normalize()
  assert.ok(axis.x < 0 && axis.y > 0)
  close(
    root
      .clone()
      .sub(new Vector3(0, H * mm))
      .normalize(),
    axis,
  )
  const fixed = new Set(
    copies
      .filter(({ face, point }) => face.s > 0 || face.facet < 3 || reliefSide(point.local) < 1e-8)
      .map(({ vertex }) => vertex),
  )
  assert.ok(fixed.size > material.length * 0.7)
  const cheeks = [-1, 1].map(
    (f) =>
      copies
        .filter(
          ({ face, point: { local: p } }) =>
            face.f === f && face.s < 0 && face.facet >= 3 && Math.abs(beakSide(p)) < 1e-8,
        )
        .sort((a, b) => b.point.local.x - a.point.local.x)[0].vertex,
  )
  assert.ok(simulate(16.1)[w].z > 10)
  close(simulate(16.2)[w], simulate(17)[w])
  const mid = simulate(16.7)
  assert.ok(mid[cheeks[0]].z < -1 && mid[cheeks[1]].z > 1)
  for (let i = 0; i <= 1000; i++) {
    const t = 16 + i / 1000,
      p = simulate(t)
    for (const k of fixed) close(p[k], base[k])
    assert.ok(Math.abs(p[w].distanceTo(root) - bill * mm) < 1e-7)
    if (t >= beakStart) {
      assert.ok(Math.abs(p[w].z) < 1e-7)
      const [a, b] = cheeks.map((k) => p[k])
      close(a, new Vector3(b.x, b.y, -b.z))
      assert.ok(b.z >= -1e-7)
    }
  }
  const final = simulate(17)
  assert.ok(final[w].y < root.y && final[w].x < root.x)
  for (const k of cheeks) close(final[k], base[k])
})

test('the close-up keeps the active tip inside the frame for every viewing angle', () => {
  for (let i = 0; i <= 100; i++) {
    const t = 16 + i / 100
    const detail = crane.detail?.(t)
    if (i === 0 || i === 100) {
      assert.equal(detail, undefined)
      continue
    }
    assert.ok(detail && detail.weight >= 0 && detail.weight <= 1)
    const pose = simulate(t)
    for (const { vertex, face, point } of copies) {
      if (face.s < 0 && face.facet >= 3 && reliefSide(point.local) > 0)
        assert.ok(pose[vertex].distanceTo(pose[detail.vertex]) < detail.width / 2)
    }
  }
})
