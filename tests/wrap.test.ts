import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector2, Vector3 } from 'three'
import { original } from '../src/physics/corner.ts'
import { layerOffset } from '../src/models/crane/layers.ts'
import { bill, billSlope as m, material, mm, triangles } from '../src/models/crane/pattern.ts'
import { simulate } from '../src/models/crane/fold.ts'
import {
  neck,
  wrap,
  bore,
  end,
  choosePitch,
  tip,
  petalHalf,
  type Base,
} from '../src/physics/wrap.ts'
import { cases, ticks, display } from '../src/physics/wrapMesh.ts'
import { groups, cut, probe, stack } from '../src/physics/wrapProbe.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
const { PI, hypot, abs } = Math
const close = (a: number, b: number, e = 1e-8) => assert.ok(abs(a - b) < e, a + ' vs ' + b)
const v = ({ a, b, z }: Base) => new Vector3(a, b, z)
const h = gauge / 2
test('each side develops from the same annular piece with unit midplane metric', () => {
  for (const pitch of [0.08, 0.1, choosePitch(), 0.27]) {
    const g = neck(pitch)
    close(g.q[3][0], 0)
    const pivot = g.ring(bill * mm).at(0)
    close(v(pivot).length(), 0)
    for (const r of [bore, 7, 13, 19, 35, end]) {
      const { cuts, at } = g.ring(r)
      close(cuts[0], 0)
      close(cuts[8], PI / 4)
      for (let j = 0; j < 8; j++) {
        const a = cuts[j],
          b = cuts[j + 1]
        assert.ok(b > a)
        for (const sign of [-1, 1]) {
          for (const z of [-h, 0, h]) {
            const t = sign * a
            assert.ok(v(at(t + 1e-9, z)).distanceTo(v(at(t - 1e-9, z))) < 2e-7)
          }
          const t = (sign * (a + b)) / 2
          const N = v(at(t, h)).sub(v(at(t, -h)))
          close(N.length(), gauge)
          if (r === bore || r === end) continue
          const eps = 1e-6
          const dr = v(g.ring(r + eps).at(t))
            .sub(v(g.ring(r - eps).at(t)))
            .multiplyScalar(0.5 / eps)
          const dt = v(at(t + eps / r))
            .sub(v(at(t - eps / r)))
            .multiplyScalar(0.5 / eps)
          close(dr.length(), 1, 2e-8)
          close(dt.length(), 1, 2e-8)
          close(dr.dot(dt), 0, 2e-8)
          close(dr.cross(dt).dot(N), gauge)
        }
      }
    }
  }
  assert.throws(() => neck(0.071))
  assert.throws(() => neck(0.1).ring(4))
  assert.throws(() => neck(0.1).ring(8).at(1))
})
test('depth order agrees with the sixteen-step tutorial by original sector', () => {
  const pose = simulate(16, true)
  const ranks = Array.from({ length: 8 }, (_, j) => {
    const t = ((j + 0.5) * PI) / 16,
      p = original('neck', 10 * Math.cos(t), 10 * Math.sin(t)).divideScalar(mm)
    const i = triangles.findIndex(({ ids }) => {
      const [a, b, c] = ids.map((i) => material[i]),
        x = b.clone().sub(a),
        y = c.clone().sub(a),
        v = new Vector2(p.x, p.y).sub(a)
      const u = v.cross(y) / x.cross(y),
        w = x.cross(v) / x.cross(y)
      return Math.min(u, w, 1 - u - w) > 1e-8
    })
    const [l, a, b] = triangles[i].ids.map((i) => pose[i])
    return { j, rank: Math.sign(a.clone().sub(l).cross(b.clone().sub(l)).z) * layerOffset(i, 16) }
  })
  const order = ranks.sort((a, b) => b.rank - a.rank).map(({ j }) => j + 1)
  assert.deepEqual(order, [4, 1, 2, 3, 6, 7, 8, 5])
  for (const pitch of [0.1, 0.223]) {
    const { cuts, at } = neck(pitch).ring(32)
    const flat = Array.from({ length: 4 }, (_, j) => (cuts[2 * j + 1] + cuts[2 * j + 2]) / 2)
    const angles = [...flat.slice().reverse(), ...flat.map((t) => -t)]
    assert.deepEqual(
      angles
        .map((t, j) => ({ j, z: at(t).z }))
        .sort((a, b) => b.z - a.z)
        .map(({ j }) => j + 1),
      order,
    )
  }
  assert.deepEqual(stack(0.1), { flat: 384, full: 259 })
  assert.deepEqual(stack(0.223), { flat: 259, full: 33 })
})
test('two skins of the rendered cross section agree with the material map', () => {
  for (const p of [0.1, 0.223]) {
    const g = neck(p),
      { boundary } = cut(p)
    for (let j = 0; j <= 600; j++) {
      const t = ((j - 300) * PI) / 1200
      for (const skin of [-h, h]) {
        const f = (r: number) => {
          const { a, b, z } = g.ring(r).at(t, skin)
          return { x: (a - m * b) / hypot(1, m) + g.pivotX, y: (m * a + b) / hypot(1, m), z }
        }
        let lo = bore,
          hi = end
        for (let i = 0; i < 40; i++) {
          const r = (lo + hi) / 2
          if (f(r).y > 0) lo = r
          else hi = r
        }
        const { x, y, z } = f(lo)
        close(y, 0)
        let best = Infinity
        for (let i = 1; i < boundary.length; i++) {
          const [a, b] = boundary[i - 1],
            [c, d] = boundary[i]
          if (a === c && b === d) continue
          const s = Math.max(
            0,
            Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)),
          )
          best = Math.min(best, (x - a - s * (c - a)) ** 2 + (z - b - s * (d - b)) ** 2)
        }
        assert.ok(best < 0.00026 ** 2, 'section error ' + Math.sqrt(best))
      }
    }
  }
})
test('ambient bend preserves depth order even between knots and through shear', () => {
  for (const trial of [...cases.map((x) => x.trial), wrap(17, 0.1, 0.45)]) {
    for (let j = 0; j < 25; j++) {
      const theta = (PI * (j + 0.41)) / 25,
        r = trial.width / theta
      const { map, section, hi, lo } = trial.bend(theta)
      for (const b of [-15, -3, 0, 1, 14])
        for (const z of [-1, -0.5, 0, 0.5, 1].map((z) => z * trial.half)) {
          const q = map({ a: 0.3, b, z }),
            x = q.y + trial.width / 2,
            y = q.z - r
          const dist = (dx: number, dy: number) => {
            const l = Math.max(0, x * dx + y * dy)
            return hypot(x - l * dx, y - l * dy)
          }
          close(q.x, 0.3)
          close(Math.min(dist(-1, 0), dist(Math.cos(theta), Math.sin(theta))), r - z)
          const { u, phi, shear } = section(b, z),
            eps = 1e-6
          const a = map({ a: 0, b: b - eps, z }),
            c = map({ a: 0, b: b + eps, z })
          const d = map({ a: 0, b, z: z - eps }),
            e = map({ a: 0, b, z: z + eps })
          close((c.y - a.y) / (2 * eps), Math.cos(phi) * u, 1e-7)
          close((e.y - d.y) / (2 * eps), Math.cos(phi) * shear - Math.sin(phi), 1e-7)
          close((e.z - d.z) / (2 * eps), Math.sin(phi) * shear + Math.cos(phi), 1e-7)
          const s = (hypot(u + 1, shear) + hypot(u - 1, shear)) / 2
          assert.ok(s <= hi + 1e-9 && u / s >= lo - 1e-9)
        }
    }
  }
})
test('folding a whole band differs from demanding a semicircle on every transverse line', () => {
  const g = display(0)
  close(
    g.points.reduce((m, p) => Math.max(m, p.b), 0),
    tip,
  )
  close(
    g.points.reduce((m, p) => Math.max(m, p.a), 0),
    petalHalf,
  )
  close(probe(0, ticks).turn, PI)
  close(probe(0, ticks).elongation, screen)
  assert.equal(choosePitch(), 0.223)
  const compact = probe(1, ticks),
    balanced = probe(2, ticks),
    free = probe(3, ticks),
    wide = probe(4, ticks)
  close(compact.diameter, 0.99894977531)
  close(compact.old, 0.71)
  close(balanced.old, 0.071 / 0.223)
  close(balanced.elongation, 0.3193112894)
  close(free.elongation, 0)
  close(free.tailStretch, 1.056952439)
  close(wide.turn, 0.431452389)
  close(wide.elongation, 0.02)
  assert.equal(groups(0.223).length, 441)
  assert.ok(balanced.old > screen && wide.old > screen)
})
test('turn about the oblique fold differs from deflection of the physical spine', () => {
  for (let i = 1; i < cases.length; i++) {
    const { trial } = cases[i],
      g = neck(trial.pitch)
    for (const k of [0, 15, 30, 45, ticks]) {
      const { map } = trial.bend((k * Math.PI) / ticks)
      const center = (r: number) => {
        const { x, y, z } = map(g.ring(r).at(0))
        return new Vector3(x, y, z)
      }
      const dt = 1e-5
      const a = center(bore + dt).sub(center(bore)),
        b = center(end).sub(center(end - dt))
      close(a.angleTo(b), probe(i, k).deflection, 1e-6)
    }
  }
})
