import { locate } from '../src/physics/warpScan.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { history, relabel, shear, slide, fieldAt } from '../src/physics/warp.ts'
import {
  h,
  apron,
  potential,
  release,
  relax,
  trials,
  necessaryDeviation,
} from '../src/physics/warpLaw.ts'
import { watch, envelope, strain, middleChord } from '../src/physics/warpProbe.ts'
import { warpMesh } from '../src/physics/warpMesh.ts'
import { station, classify, slice } from '../src/physics/warpLayers.ts'
import { tuckPose } from '../src/physics/tuckMesh.ts'

const close = (x: number, y: number, e = 1e-10) => assert(Math.abs(x - y) < e, `${x} != ${y}`)
const histories = trials.map((stock) => history(stock))
const sample = histories[1][96].zones[5]
test('energy, shear force, stiffness and fold moment from independent differentiation', () => {
  const { width, angle } = sample
  const ratio = 0.001,
    delta = 0.000001
  for (const u of [-1.41, -0.43, 0, 0.35, 1.4]) {
    const E = (q: number, t = angle) => potential({ width, angle: t }, q, ratio)
    const v = E(u)
    assert(v.tangent > 0)
    close(v.force, (E(u + delta).energy - E(u - delta).energy) / (2 * delta), 1e-8)
    close(v.tangent, (E(u + delta).force - E(u - delta).force) / (2 * delta), 1e-8)
    close(v.moment, (E(u, angle + delta).energy - E(u, angle - delta).energy) / (2 * delta), 1e-8)
    // Integrate in reference coordinates, using the inverse map and
    // Simpson's rule across each source piece, midpoints in depth.
    let sum = 0
    const n = 16384
    for (let j = 0; j < n; j++) {
      const z = h * ((2 * (j + 0.5)) / n - 1),
        d = z * u
      const cuts = [-apron, d, width - d, width + apron]
      for (let i = 0; i < 3; i++) {
        const a = cuts[i],
          b = cuts[i + 1]
        const l = (i === 1 ? width - z * angle : apron) / (b - a)
        const density = (s: number) =>
          (l - 1) ** 2 + ratio * (l * shear(sample, slide(sample, s, z, u), u)) ** 2
        sum += ((b - a) * (density(a) + 4 * density((a + b) / 2) + density(b))) / (12 * n)
      }
    }
    close(v.energy, sum, 1e-8)
  }
  assert.throws(() => potential({ angle: 3, width: 0.01 }, 1, ratio))
  assert.throws(() => relax(sample, { ratio: 0, yieldWork: -1 }, 0))
})
test('release, dissipation, residual slip, fixed carrier stages', () => {
  const b = histories[1]
  close(histories[0][72].zones[5].u, 0)
  assert(b[72].zones[5].u < -0.06)
  close(sample.u, b[48].zones[5].u)
  for (const [i, stages] of histories.entries()) {
    const stock = trials[i]
    for (const stage of stages) {
      for (const [j, zone] of stage.zones.entries()) {
        assert(zone.residual < 1e-10)
        assert(zone.loss >= 0)
        const prev = stages[stage.frame - 1]?.zones[j]?.u ?? 0
        close(zone.loss, stock.yieldWork * Math.abs(zone.u - prev))
        const free = release(zone, stock)
        close(free.moment, 0)
        assert(Math.abs(free.force) <= stock.yieldWork + 1e-10)
        assert(free.energy + free.loss <= zone.energy + 1e-12)
        if (stage.part !== 'first' && stage.step) close(prev, zone.u)
      }
    }
  }
  close(release(sample, trials[1]).angle, -1.26950045, 1e-7)
})
test('independent coordinates remain invertible across all bands, rims, and taper', () => {
  for (const stages of histories) {
    for (const stage of stages) {
      let last = -Math.PI / 4
      for (const [j, v] of stage.zones.entries()) {
        const alpha = ((j - 3) * Math.PI) / 16
        const sign = j < 3 ? -1 : 1
        const limits = [v.lo - apron, v.lo + v.width + apron].map(
          (x) => alpha + sign * Math.atan2(x, 14),
        )
        assert(Math.min(...limits) > last)
        last = Math.max(...limits)
        assert(last < Math.PI / 4)
        assert(Math.hypot(60, Math.max(-v.lo + apron, v.lo + v.width + apron)) < 62)
        assert(Math.abs(h * v.u) < 0.053)
        assert(1 - (2 * Math.abs(h * v.u)) / v.width > 0.19)
        for (const z of [-h, 0.7 * h, h]) {
          for (const X of [-0.4, 0, v.width * 0.3, v.width, v.width + 0.5]) {
            const x = slide(v, X, z)
            close(x - z * shear(v, x), X)
            for (const a of [3, 15, 21, 58, 63]) {
              const l = sign * a
              const p = { x: l * v.ny + (v.lo + X) * v.nx, y: -l * v.nx + (v.lo + X) * v.ny, z }
              const q = relabel(stage, p)
              const r = relabel(stage, q, true)
              close(p.x, r.x)
              close(p.y, r.y)
              if (a === 21) close(q.x * v.nx + q.y * v.ny - v.lo, x)
              if (a === 3 || a === 63) assert.deepEqual(p, q)
            }
          }
        }
      }
    }
  }
})
test('full strain captures high shear even when skin stretch falls', () => {
  const s = histories[1]
  const bound = necessaryDeviation(sample)
  assert(bound > 0.409 && bound < 0.411)
  for (const [i, stage] of s.entries()) {
    const map = fieldAt(stage)
    for (const w of watch(stage, true)) {
      assert(w.det > 0 && w.low <= w.lo + 1e-7 && w.high >= w.hi - 1e-7)
    }
    if (stage.part !== 'first') continue
    for (const [j, b] of stage.zones.entries()) {
      const e = envelope(b)
      assert(Math.max(1 - e.low, e.high - 1) >= necessaryDeviation(b) - 1e-9)
      if (i !== 96 && i !== 216 && i !== 240) continue
      const l = j < 3 ? -25 : 25
      for (const z of [-h, h]) {
        for (const x of [-0.65, b.width * 0.12, b.width * 0.999, b.width + 0.1]) {
          const v = { x: l * b.ny + (b.lo + x) * b.nx, y: -l * b.nx + (b.lo + x) * b.ny, z }
          const r = strain(map, relabel(stage, v, true))
          const arc = x > 0 && x < b.width
          const scale =
            (1 - z * (arc ? b.angle / b.width : 0)) /
            (1 - z * b.u * (arc ? 2 / b.width : -1 / apron))
          close(r.lo, Math.min(1, scale), 1e-6)
          close(r.hi, Math.max(1, scale), 1e-6)
          close(r.det, scale, 1e-6)
          close(r.shear, Math.abs(scale * shear(b, x)), 1e-6)
          assert(r.low >= e.low - 1e-6 && r.high <= e.high + 1e-6)
        }
      }
    }
  }
  const final = watch(s[468], true)
  close(final[0].lo, 0.3718, 0.0001)
  close(final[1].hi, 1.0716, 0.0001)
  assert(envelope(sample).high > 2 && envelope(sample).hi < 1.06)
})
test('replay covers all CCD intervals, including precrease release and refinement', () => {
  const lab = warpMesh()
  const steps = (k: number) => {
    const { part, step } = tuckPose(k)
    return part === 'first' ? step : part === 'second' ? 168 + step : 228 + step
  }
  const unique = new Set<number>()
  for (let k = 1; k <= 468; k++) {
    const a = steps(k - 1),
      b = steps(k)
    if (k === 408) assert.equal(a, 145)
    const next = k === 408 ? 144 : b
    assert.equal(Math.abs(a - next), 1)
    unique.add(Math.min(a, next))
  }
  assert.equal(unique.size, 288)
  const base = lab.frame(240),
    fine = lab.frame(408)
  assert.deepEqual(fine.positions.subarray(0, base.positions.length), base.positions)
  assert.deepEqual(lab.frame(264).positions, lab.frame(384).positions)
  assert.deepEqual(lab.frame(48).positions, lab.frame(96).positions)
})
test('mesh cuts and oriented transverse rays agree, including shared edges and missing sectors', () => {
  const lab = warpMesh()
  for (const end of [false, true]) {
    const lines = station(lab, end)
    const k = end ? 468 : 264
    const draw = lab.frame(k)
    const planes = new Map<number, number[]>()
    for (const { a, b, hits, regular } of lines) {
      assert(regular)
      if (!planes.has(b)) planes.set(b, slice(draw.positions, draw.faces, b).points)
      const p = planes.get(b)!
      const z: number[] = []
      for (let i = 0; i < p.length; i += 6) {
        if (p[i] < a !== p[i + 3] < a) {
          const t = (a - p[i]) / (p[i + 3] - p[i])
          z.push(p[i + 2] + (p[i + 5] - p[i + 2]) * t)
        }
      }
      z.sort((x, y) => x - y)
      assert.equal(z.length, hits.length)
      hits.forEach((hit, i) => close(hit.depth, z[i]))
    }
    for (const [i, stages] of [...histories, histories[1]].entries()) {
      const rows = classify(lines, stages[k], i < 3)
      assert(rows.every((v) => v.valid))
      assert.equal(rows.filter((v) => v.match).length, end ? 121 : [81, 81, 82, 82][i])
      if (end) {
        assert(rows.every((v) => v.gap > 0.01237 && v.order === '4123321458766785'))
      } else {
        assert.equal(rows[0].order, '45')
        assert.equal(rows[63].order, '41236785')
        assert(rows.filter((v) => v.match).every((v) => v.gap > 0.01199))
      }
    }
  }
})

test('a two-mark improvement does not hide a worse peak elsewhere on an old fold', () => {
  const locked = locate(histories[1], 468, false)
  const slip = locate(histories[1], 468, true)
  assert.equal(slip.count, 37790)
  assert(slip.det > 0.1058 && slip.det < 0.1059)
  close(slip.high, 2.16571853, 1e-6)
  assert(slip.high > locked.high && locked.high > 2)
  assert(slip.marker && slip.peak)
  close(slip.peak.s, 22.1)
  close(slip.peak.z, h)
  const measured = watch(histories[1][468], true)
  assert(measured.every((v) => v.high < 1.44))
})

test('two finite chords reject the beak map independently of skin slip or a derivative stencil', () => {
  for (const length of [1, 5] as const) {
    const ref = histories[0].map((s) => middleChord(s, length, false))
    close(ref[0].distance, length)
    close(ref[408].distance, length)
    assert.equal(
      ref.findIndex((v) => v.excess > 0),
      length === 1 ? 301 : 447,
    )
    assert.equal(
      ref.findIndex((v, i) => i >= 408 && v.excess > 0),
      length === 1 ? 433 : 447,
    )
    close(ref[468].distance, length === 1 ? 1.212320566149766 : 5.349237506971949)
    for (const history of histories)
      for (const [k, s] of history.entries()) {
        const actual = middleChord(s, length)
        for (const j of [0, 1]) close(actual.ends[j].distanceTo(ref[k].ends[j]), 0)
      }
    const { ends, excess, limit } = ref[468]
    // A bound on a correction, not a valid way to move the sheet by itself.
    const delta = ends[1]
      .clone()
      .sub(ends[0])
      .setLength(excess / 2)
    close(ends[0].clone().add(delta).distanceTo(ends[1].clone().sub(delta)), limit)
  }
})
