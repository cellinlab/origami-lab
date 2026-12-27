import { Vector3 } from 'three'
import { bill, mm } from '../../src/models/crane/pattern.ts'
import { assembly } from '../../src/physics/sequence.ts'
import { sequenceMesh } from '../../src/physics/sequenceMesh.ts'
import { chart } from '../../src/physics/feed.ts'
import { gauge } from '../../src/physics/prefold.ts'
import { unbase, hinge } from '../../src/physics/tuck.ts'
import {
  openStep,
  inclination,
  increments,
  reverseMesh,
  opened,
} from '../../src/physics/tuckMesh.ts'
import {
  materialCoordinates,
  section,
  station,
  straddle,
  witness,
} from '../../src/physics/tuckProbe.ts'
import settings from '../../src/physics/feed.json' with { type: 'json' }
import assert from 'node:assert/strict'

import { flow } from '../../src/physics/tuckSlip.ts'
const origin = assembly(openStep).at
const stock = chart()
function metrics(i: number, delta: number, slip: boolean) {
  const bend = hinge(inclination(i))
  const motion = flow(i)
  function at(x: number, y: number, z: number) {
    const p = origin(x, slip ? motion.carrier(y, bill * mm - x) : y, z)
    return new Vector3(...bend(...unbase(p.a, p.b, p.z)))
  }
  const exact = slip ? motion.local : witness(i)
  for (const sign of [1, -1]) {
    const x = bill * mm - sign * 6
    const length = at(x, delta, 0).distanceTo(at(x, -delta, 0)) / (2 * delta)
    assert(Math.abs(length - (sign > 0 ? 1 - exact.compression : 1 + exact.stretch)) < 1e-7)
  }
  const dx = at(bill * mm + 6.5, 0, 0)
    .sub(at(bill * mm + 5.5, 0, 0))
    .normalize()
  const dy = at(bill * mm - 5.5, 0, 0)
    .sub(at(bill * mm - 6.5, 0, 0))
    .normalize()
  assert(Math.abs(dx.angleTo(dy) - motion.fixed.turn) < 1e-7)
  let low = 1,
    high = 1,
    volume = 1,
    minWall = gauge,
    maxWall = gauge
  for (const { x, y } of stock) {
    // The two halves are related by reflection.
    if (y < 0) continue
    const thickness = at(x, y, -gauge / 2).distanceTo(at(x, y, gauge / 2))
    minWall = Math.min(minWall, thickness)
    maxWall = Math.max(maxWall, thickness)
    for (const z of [-gauge / 2, 0, gauge / 2]) {
      const a = at(x + delta, y, z)
        .sub(at(x - delta, y, z))
        .multiplyScalar(0.5 / delta)
      const b = at(x, y + delta, z)
        .sub(at(x, y - delta, z))
        .multiplyScalar(0.5 / delta)
      const n = at(x, y, z + delta)
        .sub(at(x, y, z - delta))
        .multiplyScalar(0.5 / delta)
      const mid = 0.5 * (a.lengthSq() + b.lengthSq()),
        gap = 0.5 * Math.hypot(a.lengthSq() - b.lengthSq(), 2 * a.dot(b))
      const det = a.cross(b).dot(n)
      low = Math.min(low, Math.sqrt(Math.max(0, mid - gap)))
      high = Math.max(high, Math.sqrt(mid + gap))
      volume = Math.min(volume, det)
    }
  }
  return { i, low, high, volume, minWall, maxWall }
}

function probe() {
  const old = sequenceMesh()
  const mesh = reverseMesh(old)
  const xy = materialCoordinates(mesh, old.first.frame(0))
  const end = mesh.frame(mesh.steps)
  let gap = Infinity,
    min = Infinity,
    max = 0
  for (let row = -5; row <= 5; row++)
    for (let col = -5; col <= 5; col++) {
      const hits = section(mesh, xy, station[0] + col * 0.01, station[1] + row * 0.01, end)
      assert.equal(hits.map((x) => x.sector).join(''), '4123321458766785')
      assert.equal(hits.map((x) => +x.tip).join(''), '0000111111110000')
      hits.forEach(({ sector, label, from, to }, i) => {
        assert.equal(sector, label)
        if (i) gap = Math.min(gap, from - hits[i - 1].to)
        min = Math.min(min, to - from)
        max = Math.max(max, to - from)
      })
    }
  assert(gap > 0)
  console.log('121 sections', { gap, min, max })
}
probe()
for (const k of [...straddle(), opened + increments]) console.log('knot', k, witness(k - opened))
for (const slip of [false, true]) {
  console.log('sliding labels', slip)
  if (slip)
    for (const k of [...straddle((i) => flow(i).local), opened + increments])
      console.log('knot', k, flow(k - opened).local)
  const samples = Array.from({ length: increments + 1 }, (_, i) => metrics(i, 1e-5, slip))
  console.log('positions per depth', stock.filter(({ y }) => y >= 0).length)
  for (const key of ['low', 'high', 'volume', 'minWall', 'maxWall'] as const) {
    const sense = key === 'high' || key === 'maxWall' ? -1 : 1
    const worst = samples.reduce((a, b) => (sense * a[key] < sense * b[key] ? a : b))
    console.log(key, worst[key], worst.i, 'half step', metrics(worst.i, 5e-6, slip)[key])
  }
  if (
    process.argv.includes('--accept') &&
    samples.some(
      (q) => !(q.low >= 1 - settings.limit && q.high <= 1 + settings.limit && q.volume > 0),
    )
  ) {
    console.error('REJECT: material strain outside numerical screen')
    process.exitCode = 1
  }
}
