import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import {
  decodePetal,
  retained,
  compromise,
  compression,
  gatherKnot,
  reliefResolution,
  residuals,
} from '../src/physics/petal.ts'
import { gauge } from '../src/physics/prefold.ts'
import {
  across,
  neckProbes,
  reach,
  contactReading,
  correction,
  foldAtMarks,
  refoldKnot,
} from '../src/physics/relieve.ts'
import report from '../src/physics/relieve.json' with { type: 'json' }
import { green } from '../physics/petal/strain.ts'

function read(name: string, hash: string) {
  const bytes = readFileSync('public/physics/' + name + '.bin')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash)
  return Uint8Array.from(gunzipSync(bytes)).buffer
}
const base = retained(read('petal', report.hash), read('retained', report.tail))
const gather = read('gather', report.gather)
const extra = read('relieve', report.relief)
const old = decodePetal(base, gather)
const path = decodePetal(base, gather, extra)
const at = (i: number) => path.at(i / path.count)
const close = (x: number, y: number, tol = 1e-7) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y)

test('relief inherits the complete history through 400 and rejects a different seam', () => {
  assert.equal(path.count, report.count)
  assert.equal(path.fork, 400)
  assert.equal(report.resolution, reliefResolution)
  for (let i = 0; i <= 400; i++) assert.deepEqual(path.poles(i), old.poles(i))
  assert.throws(() => decodePetal(base, undefined, extra), /parent/)
  const data = extra.slice(0)
  const words = new Uint32Array(data)
  words[6]++
  assert.throws(() => decodePetal(base, gather, data), /seam/)
  words[6]--
  words[4 + words[3]] = 1
  assert.throws(() => decodePetal(base, gather, data), /symmetry/)
  assert.throws(() => decodePetal(base, gather, extra.slice(0, -4)), /dimensions/)
  assert.throws(() => compression(path, 1e-4, gatherKnot))
})

test('the rejected correction places different material inside the same volume at 401', () => {
  const bad = contactReading(path.rejected!)
  close(bad.rest, 39.68348938)
  close(bad.mid, report.rejected)
  assert.ok(bad.mid < gauge && bad.residual < 1e-9)
  close(bad.gap, -0.00558055)
  const fixed = contactReading(at(401))
  close(fixed.mid, report.after)
  close(fixed.separation, 0.046685)
  close(fixed.gap, 0.04550474)
  assert.ok(fixed.depths.every((v) => v < -0.98))
})

test('the correction on the positive skin at 418 is necessary between two admissible states', () => {
  for (const h of [1e-3, 1e-4, 1e-5]) {
    const v = correction(path, h)
    assert.ok(v.before > 0.98 && v.after > 0.98)
    close(v.omitted, 0.97935213)
    close(v.actual, 0.98063212)
  }
})

test('the same two material probes turn in the tutorial direction during refolding', () => {
  const prior = foldAtMarks(at(refoldKnot))
  const end = foldAtMarks(at(path.count))
  const along = new Vector3(-across.y, across.x, 0)
  for (const [i, p] of neckProbes.entries()) {
    close(prior[i].angle, [114.2746, 105.6486][i], 0.001)
    close(end[i].angle, [157.4675, 164.1616][i], 0.001)
    assert.ok(Math.abs(end[i].stretch - 1) < 0.02)
    for (let k = refoldKnot; k <= path.count; k++) {
      const state = at(k)
      const left = p.clone().addScaledVector(across, -reach)
      const n = state.frame(left).normal
      const other = state.frame(p.clone().addScaledVector(across, reach)).normal
      const axis = state
        .frame(left.clone().addScaledVector(along, 0.01))
        .center.sub(state.frame(left).center)
        .normalize()
      assert.ok(axis.dot(n.cross(other)) > 0)
    }
  }
})

test('the smallest worst positional error occurs before refolding finishes', () => {
  assert.deepEqual(compromise(path), report.best)
  assert.deepEqual(compromise(old), report.previous)
  assert.ok(report.best.worst < report.previous.worst)
  assert.equal(report.best.frame, 438)
  const end = residuals(path, path.count)
  assert.deepEqual(end, report.residual[1])
  assert.ok(end.wing > report.best.worst && end.side > 23)
})

test('through-thickness Green strain is invariant under a rigid motion and detects uniaxial stretch', () => {
  const q = new Float64Array(48)
  for (const s of [1, 0.983, 1.014]) {
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) q.set([12 - j, 7, 4 + i * s], 3 * (4 * i + j))
    for (const n of [2, 3, 5]) {
      const v = green(q, n, 1, 1)
      close(v.membrane, Math.abs(s * s - 1) / 2, 1e-12)
      close(v.volume, v.membrane, 1e-12)
    }
  }
  assert.throws(() => green(q.fill(0), 3, 1, 1), /collapsed/)
})

test('whole-sheet RMS strain converges including the bends and decreases at the new endpoint', () => {
  const result = green(path.poles(path.count), 5)
  close(result.volume, report.strain.end.volume, 1e-11)
  assert.ok(result.volume > result.membrane && result.volume < report.strain.prior.volume)
  close(green(path.poles(path.count), 3).volume, result.volume, 1e-5)
})

test('the displayed cut agrees with independent mesh rays and keeps both skins in order', async () => {
  const { section } = await import('../src/physics/petalSection.ts')
  const probe = (await import('../src/physics/contactWindow.json', { with: { type: 'json' } }))
    .default
  for (const [i, uv] of probe.uv.entries()) {
    const [a, b] = uv
    const c = at(401).frame(new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)).center
    close(c.distanceTo(new Vector3().fromArray(probe.centres[i])), 0, 1e-9)
  }
  assert.throws(() => section(path, 399.9))
  close(section(path, 401).gap, 0.0482942606483449, 1e-9)
  for (let i = 4000; i <= 4790; i++) {
    const { lines } = section(path, i / 10)
    function height(j: number, x: number) {
      const pts = lines[j].points
      const b = pts.findIndex((p) => p.x >= x)
      if (b === 0) return pts[0].z
      const p = pts[b - 1],
        q = pts[b]
      return p.z + ((x - p.x) / (q.x - p.x)) * (q.z - p.z)
    }
    for (const { points } of lines) {
      close(points[0].x, -2.5)
      close(points.at(-1)!.x, 2.5)
      for (const { x, z } of points) {
        assert.ok(z > -1.4 && z < 1.2)
        for (let j = 0; j < 3; j++) assert.ok(height(j + 1, x) > height(j, x))
      }
    }
  }
})
