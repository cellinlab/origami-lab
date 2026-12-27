import { closureBound } from '../physics/feed/report.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { trackLayers } from '../physics/feed/order.ts'
import { bill, billSlope, mm } from '../src/models/crane/pattern.ts'
import {
  base,
  cols,
  curvature,
  drive,
  feedMesh,
  field,
  inner,
  outer,
  knots,
  overlap,
  spineHeight,
  support,
  witness,
} from '../src/physics/feed.ts'
import report from '../src/physics/feed.json' with { type: 'json' }
import { verifyHash } from '../src/physics/playback.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
const { PI, sin, cos, hypot, abs } = Math
const close = (v: number, target: number, tol = 1e-8) =>
  assert.ok(abs(v - target) < tol, v + ' vs ' + target)
const raw = new Uint8Array(readFileSync('public/physics/feed.bin')).buffer
const data = field(raw)
const v = ({ x, y, z }: { x: number; y: number; z: number }) => new Vector3(x, y, z)

test('browser reads the audited field, including both fixed ends and the pivot', async () => {
  await verifyHash(raw, report.hash)
  const copy = raw.slice()
  new Uint8Array(copy)[18000] ^= 1
  await assert.rejects(verifyHash(copy, report.hash))
  assert.throws(() => field(raw.slice(4)))
  assert.throws(() => field(new ArrayBuffer(raw.byteLength)))
  const n = data.q.length
  for (let j = 0; j < n; j++) {
    if (j < cols * 2 || j >= n - cols * 2) assert.deepEqual(data.d[j], { x: 0, y: 0 })
    if (j % cols === 0 || j % cols === cols - 1)
      close(data.d[j].x, Math.sign(data.q[j].y) * data.d[j].y, 1e-14)
  }
  for (const x of [inner, bill * mm, outer]) {
    const p = data.trace({ x, y: 0 }, 1)
    close(p.x, x)
    close(p.y, 0)
  }
  assert.throws(() => data.trace({ x: 0, y: 0 }, 1))
})
test('invert material labels on both sides of all seven old folds, also between knots', () => {
  for (const t of [0.037, 0.39, 0.709, 1]) {
    for (let i = 0; i < data.q.length - cols; i += 17) {
      if (i % cols === cols - 1) continue
      for (const j of [i, i + cols + 1]) {
        const p = [j, i + 1, i + cols].reduce(
          (p, k) => ({ x: p.x + data.q[k].x / 3, y: p.y + data.q[k].y / 3 }),
          { x: 0, y: 0 },
        )
        const particle = data.materialAt(p, t)
        const actual = data.trace(particle, t)
        close(hypot(actual.x - p.x, actual.y - p.y), 0)
      }
    }
  }
  close(witness(data, 0).distance, 0)
  close(witness(data, 0.5).distance, 0.1573573129)
  close(witness(data, 1).distance, 0.316638442)
  const pt = data.trace(data.mark, 1)
  close(hypot(pt.x - data.mark.x, pt.y - data.mark.y), report.maxShift)
})
test('drive differentiates to the audited metric, including shoulders and straight tails', () => {
  const core = support - 2 * report.ramp
  for (const t of [0, 0.001, 0.25, 0.563, 1]) {
    const { map, phi } = drive(t)
    close(phi(-support), 0)
    close(phi(support), PI * t)
    for (const b of [-15, -support, -9, -core, -4, -0.2, 0, core, 9, support, 11]) {
      for (const z of [-0.3295, 0, 0.3295]) {
        const h = 1e-5,
          angle = phi(b),
          scale = 1 - t * curvature(b) * z
        const p = (b: number, z: number) => v(map({ a: 2, b, z }))
        const db = p(b + h, z)
          .sub(p(b - h, z))
          .multiplyScalar(0.5 / h)
        const dz = p(b, z + h)
          .sub(p(b, z - h))
          .multiplyScalar(0.5 / h)
        close(db.distanceTo(new Vector3(0, scale * cos(angle), scale * sin(angle))), 0, 1e-7)
        close(dz.distanceTo(new Vector3(0, -sin(angle), cos(angle))), 0)
      }
    }
  }
  assert.throws(() => drive(1.1))
})
test('end tangents reach the intended angle while the two straight sections stay far apart', () => {
  for (const t of [0, 0.1, 0.51, 1]) {
    const f = (x: number) => v(drive(t).map(base({ x, y: 0 })))
    const p = f(inner + 0.001).sub(f(inner)),
      q = f(outer).sub(f(outer - 0.001))
    close(p.angleTo(q), 2 * Math.asin(sin((PI * t) / 2) / hypot(1, billSlope)), 1e-7)
  }
  close(spineHeight(0), 0)
  close(spineHeight(1), 11.7509376853)
  close(report.returnSurface, gauge / report.pitch)
  close(report.lockedMid, 3.5 * report.pitch * curvature(0))
  assert.ok(report.lockedMid > screen && report.returnSurface > 0.84)
  assert.equal(report.limit, screen)
  assert.ok(report.flat.margin > 0 && report.midReturn.margin > 0)
  assert.ok(report.sweptBound > report.oldArea && report.sweptBound < 0.05 * report.materialArea)
})
test('initially eligible rays stay in their tutorial sectors at two resolutions', () => {
  assert.deepEqual(trackLayers(data), { flat: 399, initial: 300, last: 300, always: 300 })
  assert.deepEqual(trackLayers(data, 100), { flat: 9408, initial: 7112, last: 7141, always: 7112 })
  const { stack, area } = overlap()
  close(area, report.registeredArea)
  assert.deepEqual(
    stack.map((s) => s.id),
    [4, 1, 2, 3, 6, 7, 8, 5],
  )
  for (const t of [0, 0.51, 1]) {
    const { map } = drive(t)
    stack[0].edge.forEach((p, i) => {
      const top = v(map(p))
      stack.forEach(({ edge }, j) => close(top.distanceTo(v(map(edge[i]))), j * report.pitch))
    })
  }
})
test('the viewer samples both material skins at the same subdivision as the CCD export', () => {
  const m = feedMesh()
  assert.equal(m.points.length, 103314)
  assert.equal(m.faces.length, 206624 * 3)
  assert.throws(() => m.frame(0.5))
  for (const k of [0, 17, knots]) {
    const frame = m.frame(k)
    const { map } = drive(k / knots)
    for (let j = 0; j < m.half; j += 113) {
      const [a, b] = m.pairs[j].map((i) => data.q[i])
      const q = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      for (const skin of [0, 1]) {
        const p = map(base(q, (0.5 - skin) * gauge))
        const off = 3 * (j + skin * m.half)
        assert.deepEqual([...frame.slice(off, off + 3)], [p.x, p.y, p.z].map(Math.fround))
      }
    }
  }
})

test('normal-bend closure bound uses the actual outer flat extent', () => {
  const { end, slab, restricted, tailAngle, rise } = closureBound()
  close(end, 10.1587881462)
  close(slab, 0.3295)
  close(restricted, 2.069)
  close(
    (restricted - 3.5 * report.pitch + gauge / 2) / (restricted - 3.5 * report.pitch - gauge / 2),
    (1 + screen) / (1 - screen),
  )
  close(tailAngle * slab, support - end)
  assert.ok(rise > 4 && rise < 2 * restricted && rise < spineHeight(1))
})
