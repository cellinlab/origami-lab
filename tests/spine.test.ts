import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bill, billSlope, mm } from '../src/models/crane/pattern.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
import { inclination, openStep, increments } from '../src/physics/tuckMesh.ts'
import { materialCoordinates, section } from '../src/physics/tuckProbe.ts'
import { sequenceMesh } from '../src/physics/sequenceMesh.ts'
import { director, transport, spineMesh } from '../src/physics/spineMesh.ts'
import { spine, movingBand, rejectedBand } from '../src/physics/spine.ts'
import { strips } from '../src/physics/tuckSlip.ts'
import {
  oldTurn,
  traceReturn,
  returnOnset,
  patchBounds,
  spineGauges,
  spinePlane,
  spineStation,
} from '../src/physics/spineProbe.ts'
const close = (a: number, b: number, tol = 1e-8) => assert(Math.abs(a - b) < tol, a + ' vs ' + b)
const source = sequenceMesh()
const mesh = spineMesh(source)
const end = mesh.frame(increments)
const h = gauge / 2
test('the moving band inherits the open packet including both skins and rims', () => {
  assert.equal(mesh.count, 244429)
  assert.equal(mesh.faces.length, 3 * 488854)
  assert.deepEqual(mesh.frame(0).subarray(0, 3 * source.first.count), source.first.frame(openStep))
  assert.throws(() => mesh.frame(60.5))
  assert.throws(() => spine(Math.PI))
  const xy = materialCoordinates(mesh, source.first.frame(0))
  for (const dx of [-0.05, 0, 0.05])
    for (const dy of [-0.05, 0, 0.05]) {
      const hits = section(mesh, xy, spineStation[0] + dx, spineStation[1] + dy, end, spinePlane)
      assert.equal(hits.map((p) => p.sector).join(''), '4123321458766785')
      assert(
        hits.every(
          (p, i) =>
            p.label === p.sector && p.tip === (i >= 4 && i < 12) && (!i || p.from > hits[i - 1].to),
        ),
      )
    }
})

test('two central patches stay on circular portions, clear of earlier returns and the oblique fillets', () => {
  const c = Math.hypot(1, billSlope)
  assert((6 - billSlope * strips[0].width) / c > (movingBand.radius * Math.PI) / 2)
  assert(6 / c > (movingBand.radius * Math.PI) / 2)
  for (const { width, hi } of strips) assert(width < (bill * mm - hi) * Math.tan(Math.PI / 16))
  for (const { min, max, wall, passes } of patchBounds()) {
    assert(passes && min > 1 - screen && max < 1 + screen && wall > 0.9996)
  }
  for (let i = 0; i <= increments; i++) {
    const { map } = spine(inclination(i))
    for (const { l, k, width, stretch, turn } of spineGauges(i)) {
      const xyz = (u: number, z: number) => new Vector3(...map(u, l, z))
      const axis = new Vector3(Math.sin(turn), Math.cos(turn), 0)
      const point = xyz(0, 0)
      const n = xyz(0, h).sub(xyz(0, -h)).normalize()
      const e = 1e-5
      for (const u of [0, 0.2 * width, -width * 0.57, width]) {
        const mid = xyz(u, 0)
        close(mid.distanceTo(point), k ? (2 * Math.abs(Math.sin((u * k) / 2))) / k : Math.abs(u))
        close(mid.clone().sub(point).dot(axis), 0)
        const wall = xyz(u, h).sub(xyz(u, -h))
        close(wall.length(), gauge)
        close(n.dot(wall.normalize()), Math.cos(u * k))
        const length = (z: number) => xyz(u + e, z).distanceTo(xyz(u - e, z)) / (2 * e)
        close(length(0), 1)
        close(Math.max(length(h), length(-h)) - 1, stretch)
        close(1 - Math.min(length(h), length(-h)), stretch)
      }
    }
  }
})

test('a real vertex pierces a face in the short-band control, then clears in the corrected sweep', () => {
  // A point and the three vertices of a nonincident face, found by the
  // independent interval checker. Check signed plane distance and
  // barycentric coordinates at the crossing, not screen projections.
  const ids = [48486, 48546, 48545, 48802]
  const tri = mesh.faces.findIndex(
    (x, i) =>
      i % 3 === 0 && x === ids[1] && mesh.faces[i + 1] === ids[2] && mesh.faces[i + 2] === ids[3],
  )
  assert(tri >= 0)
  const rejected = spineMesh(source, true, rejectedBand)
  function sweep(left: Float32Array, right: Float32Array) {
    return (t: number) => {
      const [p, a, b, c] = ids.map((i) =>
        new Vector3().fromArray(left, 3 * i).lerp(new Vector3().fromArray(right, 3 * i), t),
      )
      const u = b.sub(a),
        v = c.sub(a),
        x = p.sub(a)
      const n = u.clone().cross(v)
      return {
        s: x.clone().cross(v).dot(n) / n.lengthSq(),
        q: u.clone().cross(x).dot(n) / n.lengthSq(),
        d: n.normalize().dot(x),
      }
    }
  }
  const old = sweep(rejected.frame(59), rejected.frame(60))
  let lo = 0,
    hi = 1
  assert(old(0).d > 0 && old(1).d < 0)
  for (let j = 0; j < 40; j++) {
    const mid = (lo + hi) * 0.5
    if (old(mid).d > 0) lo = mid
    else hi = mid
  }
  const hit = old(hi)
  assert(hit.s > 0 && hit.q > 0 && hit.s + hit.q < 1)
  assert(hi > 0.91 && hi < 0.92)
  const ok = sweep(mesh.frame(59), end)
  assert(ok(hi).d > 0.004 && ok(1).d > 0.004)
})

test('the original material line retains its thickness even on the tight old returns', () => {
  const { map } = spine(Math.PI / 2)
  for (let j = 0; j < source.raw.length; j += 41) {
    const p = source.raw[j]
    const at = (z: number) => new Vector3(...transport(map, director({ ...p, z })))
    close(at(-h).distanceTo(at(h)), gauge)
    close(at(0).distanceTo(at(h).lerp(at(-h), 0.5)), 0)
  }
  const result = oldTurn(60)
  close(result.extension, 0.994868477)
  close(result.compression, 0.900915535)
  assert(result.compression > screen)
})

test('the two marks that fail at the beak already cross the screen at the front precrease and lift', () => {
  const { back, front } = returnOnset()
  close(back, 0.5530973802)
  close(front, 0.6126615543)
  for (let k = 0; k <= 24; k++) {
    for (const frame of [24 + k, 72 + k]) {
      const v = traceReturn(frame)!
      const expected = ((gauge / 2) * k) / (24 * 0.042)
      close(v.compression, expected, 3e-8)
      close(v.extension, expected, 3e-8)
      if (k === 0) assert(v.compression < screen && v.extension < screen)
      else assert(v.compression > screen && v.extension > screen)
    }
  }
  assert.equal(traceReturn(324), null)
  assert.deepEqual(traceReturn(264), traceReturn(384))
  const from = traceReturn(240)!,
    to = traceReturn(408)!
  close(from.compression, to.compression, 1e-9)
  close(from.extension, to.extension, 1e-9)
  from.points.forEach((v, i) => close(v.distanceTo(to.points[i]), 0, 1e-12))
})
