import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodePetal, retained } from '../src/physics/petal.ts'
import { decodeKami } from '../src/physics/kami.ts'
import { vertices } from '../src/line/skins.ts'
import {
  beats,
  cell,
  checkpoint,
  cursor,
  fixture,
  program,
  sag,
  lips,
  cupMargin,
  bellows,
  gates,
} from '../src/line/handoff.ts'
import { crossing } from '../src/line/check.ts'
import { Vector3 } from 'three'

const read = (s: string) =>
  Uint8Array.from(gunzipSync(readFileSync('public/physics/' + s + '.bin'))).buffer
const sheet = decodeKami(
  decodePetal(retained(read('petal'), read('retained')), read('gather'), read('relieve')),
  read('kami'),
)
const plan = program(sheet),
  { nodes, marks } = plan
test('B09-02 renders the two audited skins at their own material coordinates', () => {
  const N = 225 ** 2,
    j = 18 * 226
  for (const i of [1, 18, 127, 241]) {
    const q = nodes[i],
      data = vertices(sheet.poles(q.k)),
      p = sheet.at(q.k / sheet.count).grid(fixture.samples)
    let worst = 0
    for (let k = 0; k < N; k++) {
      const u = new Vector3().fromArray(data, 3 * k)
      const v = new Vector3().fromArray(data, 3 * (k + N))
      worst = Math.max(
        worst,
        u.distanceTo(p.x[k].clone().add(p.d[k])),
        v.distanceTo(p.x[k].clone().sub(p.d[k])),
      )
    }
    assert.ok(worst < 1e-10)
    for (const [k, t] of [
      [j, q.upper],
      [N + j, q.back],
      [N - j - 1, q.lower],
    ] as const)
      assert.ok(Math.hypot(t.y - data[k * 3 + 1], t.z - data[k * 3 + 2] - fixture.datum) < 1e-8)
  }
})
test('Rim correspondence keeps both bellows open through tilt and reversal', () => {
  let gap = Infinity
  const edges = nodes.map((q) => lips(sheet, q))
  for (let i = 0; i < nodes.length; i++) {
    const q = nodes[i]
    for (const upper of [true, false]) {
      const side = upper ? 'upper' : 'lower',
        walls = bellows(q, edges[i][side], upper)
      for (const strip of walls) {
        const u = strip[0]
          .clone()
          .sub(new Vector3(0, upper ? q.y : fixture.lowerY, 0))
          .setZ(0)
        const v = strip[2]
          .clone()
          .sub(new Vector3(0, upper ? q.y : fixture.lowerY, 0))
          .setZ(0)
        assert.ok(u.dot(v) > 0, 'lip folded through its own bore')
      }
    }
    if (i) gap = Math.min(gap, cupMargin(nodes[i - 1], q, edges[i - 1].upper, edges[i].upper))
  }
  assert.ok(gap > 1.6)
  const q = nodes[marks[4]],
    r = edges[marks[4]].upper
  const bad = { ...q, ballY: r[12].y, ballZ: r[12].z }
  assert.ok(cupMargin(bad, bad, r, r) < 0)
})
test('No jump at the handoff, ascent and release, at all 245 waypoints', () => {
  assert.equal(marks.length, beats.length)
  assert.equal(nodes.length, 245)
  for (let j = 0; j < marks.length; j++) {
    const b = cursor(plan, beats[j])
    assert.equal(b.step, j)
    assert.equal(b.index, marks[j])
  }
  assert.ok(nodes[marks[2]].ballY === fixture.parkY)
  assert.ok(nodes[marks[4]].z < 51)
  assert.ok(nodes[marks[5]].z === 126)
  assert.ok(nodes[marks[6]].nz < 0)
  for (let i = marks[4]; i < marks[7]; i++) {
    for (const u of [0, 0.33, 0.66, 1]) {
      const q = plan.at(i + u)
      const r = Math.hypot(q.ballY - q.back.y, q.ballZ - q.back.z)
      assert.ok(r <= fixture.nose + 1e-8 && r > 3.18)
    }
    if (i >= marks[5]) {
      const a = nodes[i],
        b = nodes[i + 1]
      for (const q of [a, b]) {
        const dy = b.back.y - a.back.y,
          dz = b.back.z - a.back.z
        assert.ok(dy * q.ny + dz * q.nz > 0.91 * Math.hypot(dy, dz))
      }
    }
  }
})
test('Handoff assembly fits at all tool poses, including the slide limits', () => {
  const states = nodes.map(cell)
  const bad = { ...nodes[0], ballY: 90 }
  assert.throws(() => cell(bad), /overhang/)
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1],
      b = states[i]
    for (let j = 0; j < a.length; j++)
      for (let k = 0; k < j; k++) {
        if (a[j].id === 'handoff-tip' && a[k].id === 'tool1-cup') continue // annular strip test above
        assert.ok(!crossing(a[j], a[k], b[j], b[k]))
      }
  }
})
test('A fault stays latched on its gate even across a long frame', () => {
  for (const [i, g] of gates.entries()) {
    const end = beats[g.at]
    for (const t of [0, end - 0.1, end])
      assert.deepEqual(checkpoint(t, 23, i), { time: end, halt: true })
    assert.equal(checkpoint(end, 0.1, -1).halt, false)
  }
  assert.throws(() => checkpoint(1, -1, 0))
})
test('Stepped cantilever reduces to the solid beam under gravity and a tip load', () => {
  const len = fixture.length - 12
  const s = sag(0.1, len),
    moment = 4 * Math.PI
  assert.ok(Math.abs(s.tip - (0.1 * len ** 3) / (3 * 200000 * moment)) < 1e-12)
  assert.ok(
    Math.abs(s.gravity - (7.85e-6 * 9.81 * 4 * Math.PI * len ** 4) / (8 * 200000 * moment)) < 1e-12,
  )
  assert.ok(sag(0.1).gravity < 0.019 && sag(0.1).tip < 0.031)
  assert.throws(() => sag(-1))
})
