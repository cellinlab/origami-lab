import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { Vector2, Vector3 } from 'three'
import { simulate } from '../src/models/crane/fold.ts'
import { bill, billSlope as m, triangles, material, mm } from '../src/models/crane/pattern.ts'
import { base, chart, knots, field, overlap } from '../src/physics/feed.ts'
import { gauge, screen } from '../src/physics/prefold.ts'
import report from '../src/physics/feed.json' with { type: 'json' }
import { neck, axialSign } from '../src/physics/wrap.ts'
import { broad } from '../src/physics/loose.ts'
import { sequenceMesh } from '../src/physics/sequenceMesh.ts'
import {
  crossings,
  assembly,
  position,
  done,
  straight,
  folded,
  tight,
  perTurn,
  pressing,
  pressSteps,
  readLabel,
  surfaceLine,
  windowA,
  windowB,
  feedB,
  sampleA,
} from '../src/physics/sequence.ts'
const { PI, cos, sin, atan2, hypot, abs } = Math
const data = field(new Uint8Array(readFileSync('public/physics/feed.bin')).buffer)
const close = (v: number, w: number, tol = 1e-8) => assert.ok(abs(w - v) < tol, v + ' vs ' + w)
const c = hypot(1, m)
const h = gauge / 2
const xyz = ({ a, b, z }: { a: number; b: number; z: number }) => new Vector3(axialSign * a, b, z)
function ideal(t: number) {
  const pos = simulate(t)
  return (x: number, y: number) => {
    const p = new Vector2(-2 + x / mm, -y / mm)
    for (const { ids } of triangles) {
      const [a, b, c] = ids.map((i) => material[i]),
        u = b.clone().sub(a),
        v = c.clone().sub(a),
        r = p.clone().sub(a)
      const s = r.cross(v) / u.cross(v),
        w = u.cross(r) / u.cross(v)
      if (Math.min(s, w, 1 - s - w) > -1e-10)
        return pos[ids[0]]
          .clone()
          .multiplyScalar(1 - s - w)
          .addScaledVector(pos[ids[1]], s)
          .addScaledVector(pos[ids[2]], w)
    }
    throw Error('outside tutorial mesh')
  }
}
// Measure normals in neighboring flat regions. The axis is directed
// outwards from the material corner, also on the negative-angle side.
function hinges(point: (x: number, y: number) => Vector3) {
  const frame = Array.from({ length: 8 }, (_, i) => {
    const a = ((i - 3.5) * PI) / 16,
      x = cos(a),
      y = sin(a)
    const f = (r: number, s: number) => point(x * r - y * s, y * r + x * s)
    const o = f(30, 0),
      u = f(31, 0).sub(o).normalize(),
      v = f(30, 0.1).sub(o).normalize()
    return { u, v, n: u.clone().cross(v).normalize() }
  })
  return frame.slice(1).map(({ n }, i) => {
    const { u, v, n: l } = frame[i]
    const axis = u
      .clone()
      .multiplyScalar(cos(PI / 32))
      .addScaledVector(v, sin(PI / 32))
    return atan2(axis.dot(l.clone().cross(n)), l.dot(n))
  })
}
test('all seven signed rotations follow the tutorial on both halves of the neck', () => {
  const lift = (s: number) => {
    const w = (PI * (1 - cos(PI * s))) / 4
    return (perTurn * 2 * atan2(sin(PI / 8) * sin(w), cos(w))) / PI
  }
  for (const [t, k] of [
    [5, 0],
    [5.5, 12],
    [6.5, 36],
    [7.6, 48],
    [8 + 1 / 6, 36],
    [8.7, 24 + lift(0.55)],
    [9.125, 60],
    [9.5, 48],
    [9.75, 48 + lift(0.5)],
    [10.5, 84],
    [11.5, 108],
    [12.5, 120],
    [13.9, 120],
    [14.5, 132],
    [15.5, 156],
    [16, 168],
  ]) {
    const ref = hinges(ideal(t))
    const { at } = assembly(k)
    hinges((x, y) => xyz(at(x, y))).forEach((theta, i) => {
      close(sin(theta), sin(ref[i]))
      close(cos(theta), cos(ref[i]))
    })
  }
})
test('precrease also goes to the tutorial side of the straight packet', () => {
  const f = ideal(16.1)
  const p = (a: number, b: number) => f(bill * mm - (m * a + b) / c, (a - m * b) / c)
  const o = p(2, 0),
    u = p(2.1, 0).sub(o).normalize(),
    v = o.clone().sub(p(2, -0.1)).normalize()
  const turn = u.cross(v).dot(p(2, 0.1).sub(o).normalize())
  const { map } = pressing(knots / 2)
  const d = (b: number) => {
    const { x, y, z } = map({ a: 0, b, z: 0 })
    return new Vector3(axialSign * x, y, z)
  }
  const tail = (b: number) =>
    d(b + 0.1)
      .sub(d(b))
      .normalize()
  close(new Vector3(axialSign, 0, 0).cross(tail(-13)).dot(tail(13)), turn)
})
test('every displayed interval is an audited segment or its reverse, including the last knot', () => {
  const count = 7 * perTurn
  const path = Array.from({ length: done + 1 }, (_, i) => {
    const s = position(i)
    return s.assembly ? s.step : count + s.step
  })
  close(path[0], 0)
  close(path[straight], count)
  close(path[folded], count + knots)
  close(path[tight], count + knots + pressSteps)
  close(path[done], count)
  assert.equal(new Set(path).size, 253)
  for (let i = 1; i <= done; i++) {
    assert.ok(Number.isInteger(path[i]))
    assert.equal(abs(path[i] - path[i - 1]), 1)
  }
  for (let i = 0; i <= 84; i++) assert.equal(path[tight + i], path[tight - i])
  assert.throws(() => position(done + 1))
  assert.throws(() => assembly(-1))
  assert.throws(() => pressing(85))
})
test('same material coordinates reach the straight neck on both skins and the midplane', () => {
  const start = assembly(0),
    end = assembly(168)
  for (const q of chart())
    for (const z of [-h, 0, h]) {
      const p = start.at(q.x, q.y, z)
      close((m * p.a + p.b) / c, bill * mm - q.x)
      close(p.z, q.y)
      close((-p.a + m * p.b) / c, z)
      close(xyz(end.at(q.x, q.y, z)).distanceTo(xyz(base(q, z))), 0, 1e-12)
    }
  for (let k = 0; k <= 168; k += 0.5) {
    const { at, strains } = assembly(k)
    for (const q of [
      [4, -1],
      [60, 10],
      [14, -7],
      [5, 1.2],
      [37, 0],
    ])
      close(xyz(at(q[0], q[1], h)).distanceTo(xyz(at(q[0], q[1], -h))), gauge)
    assert.ok(Math.max(...strains) <= report.returnSurface + 1e-12)
  }
  close(Math.max(...assembly(48).strains), report.returnSurface)
})
test('all eight flats cover the plotted cut and both input windows stay on their outer flats', () => {
  const { pivotX, pivotY, q } = neck(report.pitch, true)
  for (const a of [windowA[0], sampleA, windowA[3]])
    for (const b of [-windowB, windowB]) {
      const x = pivotX + (a - m * b) / c,
        y = pivotY - (m * a + b) / c
      assert.ok(y > 15 && x > 0 && x < y * Math.tan(PI / 16))
      for (const [j, [X, Y]] of q.entries()) {
        if (j && a !== sampleA) continue
        const r = hypot(x - X, y - Y),
          angle = atan2(x - X, y - Y)
        const u = j % 2 ? ((j + 1) * PI) / 16 - angle : (j * PI) / 16 + angle
        const v = base({ x: r * cos(u), y: r * sin(u) })
        close(a, v.a)
        close(b, v.b)
        close(v.z, [3.5, 0.5, 1.5, 2.5][j] * report.pitch)
      }
    }
  for (let k = knots; k <= knots + pressSteps; k++) {
    const { map, scale, curvature } = pressing(k)
    assert.ok(curvature * (3.5 * report.pitch + h) < 1)
    for (const s of [1, -1])
      for (const a of windowA) {
        let last = -windowB
        for (let i = 1; i <= 256; i++) {
          const b = windowB * (i / 128 - 1),
            v = feedB(a, b, s, scale)
          assert.ok(v - last > (0.39 * windowB) / 128)
          last = v
          if (i % 32 === 0)
            assert.deepEqual(readLabel(data, a, b, s, 1, scale), readLabel(data, a, v, s, 1, 1))
        }
        close(last, windowB)
      }
    const { stack } = overlap()
    for (let j = 0; j < stack[0].edge.length; j += 7) {
      const pp = stack.map(({ edge }) => map(edge[j]))
      pp.forEach(({ x, y, z }, i) =>
        close(hypot(x - pp[0].x, y - pp[0].y, z - pp[0].z), i * report.pitch),
      )
    }
  }
})
test('tightening exceeds the material screen even with continued sliding', () => {
  assert.ok(-surfaceLine(data, 60).inside < screen)
  assert.ok(-surfaceLine(data, 61).inside > screen)
  const stop = surfaceLine(data, 84, false),
    slide = surfaceLine(data, 84)
  close(stop.inside, -0.979881177)
  close(slide.inside, -0.948670291)
  close(stop.outside, 0.909328995)
  close(slide.outside, 0.364095107)
  assert.ok(pressing(84).rise > 7 * report.pitch + gauge)
})
test('one mesh from flat to full squeeze, identical topology and coordinates at the join', () => {
  const { first, second } = sequenceMesh()
  assert.equal(first.count, 73502)
  assert.equal(first.faces.length, 147000 * 3)
  assert.equal(first.faces, second.faces)
  assert.equal(first.count, second.count)
  assert.deepEqual(first.frame(first.steps), second.frame(0))
})
test('local screen markers bracket distinct crossings on the existing playback knots', () => {
  const { center, lift, inside } = crossings(data)
  assert.deepEqual(
    [center.previous, center.next, lift.previous, lift.next, inside.previous, inside.next],
    [3, 4, 72, 73, 324, 325],
  )
  close(assembly(center.at).strains[3], screen)
  close(assembly(position(lift.at).step).strains[5], screen)
  close(-surfaceLine(data, inside.at - straight).inside, screen)
  close(assembly(position(73).step).strains[5], report.returnSurface / 24)
  close(assembly(position(72).step).strains[5], 0)
})

test('the four flats beside the wide returns keep the tutorial normals, including the reverse trip', () => {
  // Use a common flat panel as the reference. The whole crop may rotate
  // in space. Check all four frames in this basis including handedness.
  function frames(at: (x: number, y: number) => Vector3) {
    const panel = [-36, -8, 8, 36].map((degrees) => {
      const theta = (degrees * PI) / 180
      const x = 45 * cos(theta),
        y = 45 * sin(theta),
        o = at(x, y)
      const u = at(x + 0.05, y)
        .sub(o)
        .normalize()
      const v = at(x, y + 0.05)
        .sub(o)
        .normalize()
      return [u, v, u.clone().cross(v).normalize()]
    })
    return panel.flat().flatMap((dir) => panel[2].map((u) => u.dot(dir)))
  }
  const lift = (s: number) => {
    const w = (PI * (1 - cos(PI * s))) / 4
    return (perTurn * 2 * atan2(sin(PI / 8) * sin(w), cos(w))) / PI
  }
  for (const [time, k] of [
    [5, 0],
    [5.5, 12],
    [6.5, 36],
    [7.6, 48],
    [8 + 1 / 6, 36],
    [8.7, 24 + lift(0.55)],
    [9, 48],
    [9.125, 60],
    [9.5, 48],
    [9.75, 48 + lift(0.5)],
    [10, 72],
  ]) {
    const goal = frames(ideal(time))
    const { at } = broad(k)
    const actual = frames((x, y) => {
      const [a, b, z] = at(x, y)
      return xyz({ a, b, z })
    })
    actual.forEach((v, i) => close(v, goal[i]))
  }
})

test('the beak markers use the same skin and signed return as the step 9 tutorial', async () => {
  const { returnMarks } = await import('../src/physics/returnMarks.ts')
  const { neckProbes } = await import('../src/physics/relieve.ts')
  const flat = assembly(0)
  const c = cos(PI / 8),
    s = sin(PI / 8)
  for (const [i, { x, y }] of returnMarks.entries()) {
    const p = neckProbes[i]
    close(p.x, x - 2 * mm)
    close(p.y, -y)
    close(p.z, i ? h : -h)
    const o = xyz(flat.at(x, y))
    const u = xyz(flat.at(x + 1, y)).sub(o)
    const v = xyz(flat.at(x, y - 1)).sub(o)
    const depth = xyz(flat.at(x, y, p.z)).sub(o)
    close(u.cross(v).dot(depth), p.z)
    for (const step of [8.7, 9]) {
      const f = ideal(step)
      const normal = (d: number) => {
        const a = x - s * d,
          b = y + c * d
        const at = f(a, b)
        const axis = f(a + 0.01 * c, b + 0.01 * s)
          .sub(at)
          .normalize()
        const n = axis
          .clone()
          .cross(f(a - 0.01 * s, b + 0.01 * c).sub(at))
          .normalize()
        return { axis, n }
      }
      const l = normal(-3),
        r = normal(3)
      if (step === 9) close(l.n.dot(r.n), -1)
      else assert.ok(l.axis.dot(l.n.cross(r.n)) > 0)
    }
  }
})
