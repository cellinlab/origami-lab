import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bill, billSlope, material, mm } from '../src/models/crane/pattern.ts'
import { simulate } from '../src/models/crane/fold.ts'
import { sequenceMesh } from '../src/physics/sequenceMesh.ts'
import { folded, straight, perTurn, position } from '../src/physics/sequence.ts'
import { gauge } from '../src/physics/prefold.ts'
import { axialSign } from '../src/physics/wrap.ts'
import { angles, hinge, project, unbase } from '../src/physics/tuck.ts'
import {
  finish,
  increments,
  inclination,
  opened,
  openStep,
  reverseMesh,
  tuckPose,
  unfolded,
} from '../src/physics/tuckMesh.ts'
import {
  station,
  materialCoordinates,
  section,
  straddle,
  witness,
} from '../src/physics/tuckProbe.ts'
import { flow, strips, rootBound } from '../src/physics/tuckSlip.ts'

const source = sequenceMesh()
const mesh = reverseMesh(source)
const close = (a: number, b: number, eps = 1e-8) => assert(Math.abs(a - b) < eps, a + ' vs ' + b)

test('release the broad precrease, reopen the previous spine, then reverse', () => {
  for (let k = 0; k < straight; k++)
    assert.deepEqual(tuckPose(k), { part: 'first', step: position(k).step })
  for (let k = straight; k < unfolded; k++)
    assert.deepEqual(tuckPose(k), {
      part: 'second',
      step: folded - straight - Math.abs(folded - k),
    })
  for (let k = unfolded; k < opened; k++)
    assert.deepEqual(tuckPose(k), { part: 'first', step: 7 * perTurn - (k - unfolded) })
  for (let k = opened; k <= finish; k++)
    assert.deepEqual(tuckPose(k), { part: 'tuck', step: k - opened })
  for (const i of [-1, 1.5, Infinity, NaN, finish + 1]) assert.throws(() => tuckPose(i), RangeError)
  assert.deepEqual(source.first.frame(perTurn * 7), source.second.frame(0))
  assert.deepEqual(source.first.frame(openStep), mesh.frame(0).subarray(0, source.first.count * 3))
  assert.equal(mesh.count, 116729)
  assert.equal(mesh.faces.length / 3, 233454)
  assert.equal(mesh.parents.length, 43227)
  assert.throws(() => mesh.frame(0.5), RangeError)
})

test('mirror halves close on the same spine and both oblique rays agree', () => {
  for (let i = 0; i <= increments; i++) {
    const h = inclination(i),
      bend = hinge(h),
      { turn } = angles(h)
    const p = new Vector3(Math.sin(h), billSlope, Math.cos(h))
    const q = new Vector3(
      -Math.sin(h) * Math.cos(turn),
      Math.sin(h) * Math.sin(turn),
      Math.cos(h),
    ).addScaledVector(new Vector3(Math.sin(turn), Math.cos(turn), 0), billSlope)
    close(p.distanceTo(q), 0)
    for (const l of [6, 0, -6])
      for (const z of [-gauge / 2, 0, gauge / 2]) {
        const left = bend(-0.3, l, z),
          right = bend(0.3, l, z)
        close(left[0], right[0])
        close(left[1], right[1])
        close(left[2], -right[2])
        close(bend(0, l, z)[2], 0)
      }
  }
  for (const row of mesh.rows.slice(0, 512)) {
    const v = unbase(...project(...hinge(0)(...row)))
    v.forEach((x, j) => close(x, row[j]))
  }
})

test('final signed spine turn matches the actual step 17 tutorial in the viewer frame', () => {
  const pose = simulate(17)
  const at = (x: number) =>
    pose[material.findIndex((p) => Math.hypot((p.x + 2) * mm - x, p.y * mm) < 1e-8)]
  const a = at(bill * mm)
    .clone()
    .sub(at(75))
    .normalize()
  const b = at(0)
    .clone()
    .sub(at(bill * mm))
    .normalize()
  const xyz = (l: number) => {
    const [x, y, z] = project(...hinge(Math.PI / 2)(0, l, 0))
    return new Vector3(axialSign * x, y, z)
  }
  const c = xyz(-5).sub(xyz(-7)).normalize(),
    d = xyz(7).sub(xyz(5)).normalize()
  close(c.dot(d), a.dot(b))
  close(c.cross(d).z, a.cross(b).z)
})

test('the 8 tip plies reverse between 4 neck plies on either side', () => {
  const xy = materialCoordinates(mesh, source.first.frame(0))
  const final = mesh.frame(increments)
  for (const da of [-0.05, 0, 0.05])
    for (const db of [-0.05, 0, 0.05]) {
      const hits = section(mesh, xy, station[0] + da, station[1] + db, final)
      assert.equal(hits.map((p) => p.sector).join(''), '4123321458766785')
      hits.forEach((p, j) => {
        assert.equal(p.tip, j >= 4 && j < 12)
        assert.equal(p.label, p.sector)
        close(p.to - p.from, gauge, 5e-7)
        if (j) assert(p.from - hits[j - 1].to > 0.012999)
      })
    }
})

test('transverse flow stays in the central panel, is invertible and preserves its boundaries', () => {
  for (let i = 0; i <= increments; i++) {
    const { label, carrier, local } = flow(i)
    for (const { lo, hi, width } of strips) {
      assert(width < (bill * mm - hi) * Math.tan(Math.PI / 16))
      for (const l of [lo, lo + 1, lo > 0 ? 6 : -6, hi - 1, hi]) {
        let last = -2 * width
        for (let j = -20; j <= 20; j++) {
          const u = (j * width) / 20
          const y = label(u, l)
          assert(y > last)
          if (l === lo || l === hi || Math.abs(j) === 20 || !i) close(y, u)
          close(carrier(y, l), u)
          last = y
        }
      }
    }
    for (const l of [-6, 6]) {
      const eps = 1e-5
      const point = (y: number) => new Vector3(...hinge(inclination(i))(carrier(y, l), l, 0))
      close(
        point(eps).distanceTo(point(-eps)) / (2 * eps),
        l > 0 ? 1 - local.compression : 1 + local.stretch,
        1e-7,
      )
    }
  }
})
test('both charts fail the material screen despite the reduced peak at the seam', () => {
  assert.deepEqual(straddle(), [423, 424])
  assert.deepEqual(
    straddle((i) => flow(i).local),
    [436, 437],
  )
  const { local } = flow(increments)
  close(local.compression, 0.2128451638)
  close(local.stretch, 0.3218429585)
  assert(local.compression < witness(increments).compression)
  assert(local.stretch < witness(increments).stretch)
})

test('fixed root geometry requires excess length even with redistributed material', () => {
  const two = rootBound(2),
    thirtyTwo = rootBound(32)
  close(two.length, 4.6652935353)
  close(thirtyTwo.length, 5.1182162128)
  assert(two.strain > 0.02 && thirtyTwo.strain > 0.163)
  assert(rootBound(256).length > thirtyTwo.length)
})
