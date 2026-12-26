import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Triangle, Vector3 } from 'three'
import { simulate } from '../../src/models/crane/fold.ts'
import { triangles } from '../../src/models/crane/pattern.ts'
import { correct } from '../../src/physics/beak.ts'
import { adjust } from '../../src/physics/fan.ts'
import { refine, type Plan } from '../../src/physics/round.ts'
import { decodeSquare } from '../../src/physics/square.ts'
import { timeOf } from '../../src/physics/squareStart.ts'
import report from '../../src/physics/square.json' with { type: 'json' }
import plans from '../../src/physics/patches.json' with { type: 'json' }
import reports from '../../src/physics/fan.json' with { type: 'json' }
import beak from '../../src/physics/beak.json' with { type: 'json' }
import { hash, load } from '../round/files.ts'
import { diskLimit, repairEnvelope, smoothLimit } from './smooth.ts'
import { obstruction } from './bounds.ts'

const file = readFileSync('public/physics/square.bin')
assert.equal(hash(file), report.hash)
const field = decodeSquare(Uint8Array.from(file).buffer)
const flat = simulate(1)
const chart = triangles.map(({ ids: [a, b, c] }) => new Triangle(flat[a], flat[b], flat[c]))
function patch(name: string, digest: string) {
  const file = readFileSync('public/physics/' + name + '.bin')
  assert.equal(hash(file), digest)
  return Uint8Array.from(gunzipSync(file)).buffer
}
const degrees = 180 / Math.PI
function record(step: 9 | 17) {
  const doc = reports.find((d) => d.step === step)!
  const raw = load(step)
  const original = step === 9 ? raw : correct(raw, patch('beak', beak[0].beak.hash))
  const plan = plans[step] as Plan
  assert.equal(hash(JSON.stringify(plan)), doc.refinement.planHash)
  const path = refine(adjust(original, step, patch('fan-' + step, doc.fan.hash)), plan)
  const { fixed } = obstruction(path)
  const { u, faces } = path.frame(0)
  const adjacent = faces.filter((f) => fixed.edge.every((i) => f.includes(i)))
  assert.equal(adjacent.length, 2)
  const ids = [...new Set(adjacent.flat())]
  assert.equal(ids.length, 4)
  const panelIds = ids.map((i) => {
    const matches = chart.flatMap((tri, j) => (tri.containsPoint(u[i]) ? [j] : []))
    assert.equal(matches.length, 1)
    return matches[0]
  })
  // All four points lie strictly inside the same convex tutorial panel,
  // even if the triangulator inserted a diagonal through the patch.
  const panel = triangles[panelIds[0]].face
  for (const id of panelIds) assert.equal(triangles[id].face, panel)
  const points = ids.map((i) => u[i])
  const diameter = Math.max(...points.flatMap((a) => points.map((b) => a.distanceTo(b))))
  const angles = (p: Vector3[]) => {
    const [a, b] = adjacent.map(([i, j, k]) =>
      Triangle.getNormal(p[ids.indexOf(i)], p[ids.indexOf(j)], p[ids.indexOf(k)], new Vector3()),
    )
    return Math.atan2(a.clone().cross(b).length(), a.dot(b)) * degrees
  }
  const loc = points.map((p, i) => chart[panelIds[i]].getBarycoord(p, new Vector3())!)
  for (let i = 0; i <= 340; i++) {
    const pose = simulate(1 + i / 20, true)
    const ideal = loc.map(({ x, y, z }, k) => {
      const [a, b, c] = triangles[panelIds[k]].ids
      return pose[a]
        .clone()
        .multiplyScalar(x)
        .addScaledVector(pose[b], y)
        .addScaledVector(pose[c], z)
    })
    assert.ok(angles(ideal) < 1e-7)
  }
  const turn = Array.from({ length: field.count + 1 }, (_, j) => {
    const s = field.at(timeOf(j * field.inc))
    return angles(points.map((p) => s.map(p)))
  })
  // Integrating |Dn| along a segment in the convex material footprint
  // bounds any two smooth normals. 'lower' also holds at z=0.
  const smooth =
    Math.max(...report.spans.map((r) => r.curvatureBound / r.lower)) * diameter * degrees
  const frames = path.series.map((r) => ids.map((i) => new Vector3().fromArray(r, i * 3)))
  const later = frames.map(angles)
  const limit = smoothLimit(points, frames)
  assert.ok(limit && limit.move > 0)
  const disk = diskLimit(points, frames)
  // Fixed positive weights selected to reduce the worst residual.
  // The lower / upper comparison does not require optimal weights.
  const weights = step === 9 ? [1483, 270, 1412, 835] : [398, 1070, 1535, 997]
  const repair = repairEnvelope(points, frames, weights)
  assert.ok(repair.peak >= Math.max(disk.move, limit.move, repair.minimum))
  const forced = Math.acos(fixed.dot) * degrees
  assert.ok(Math.max(...turn) < 5 && smooth < 15 && forced > 90)
  assert.ok(later.every((a) => a >= forced - 1e-8))
  return {
    step,
    edge: fixed.edge,
    ids,
    faces: adjacent,
    limit,
    disk,
    repair,
    weights,
    xy: points.map((p) => [p.x, p.y]),
    panelIds,
    diameter,
    smooth,
    forced,
    turn,
    later,
  }
}
const data = [record(9), record(17)]
for (const {
  step,
  edge,
  panelIds,
  diameter,
  smooth,
  forced,
  turn,
  later,
  limit,
  disk,
  repair,
} of data)
  console.log({
    step,
    edge,
    panelIds,
    diameter,
    smooth,
    forced,
    limit,
    disk,
    repair,
    peak: Math.max(...turn),
    terminal: turn.at(-1),
    first: later[0],
  })
const filename = 'src/physics/history.json'
if (process.argv.includes('--record')) writeFileSync(filename, JSON.stringify(data, null, 2) + '\n')
else {
  const old = JSON.parse(readFileSync(filename, 'utf8'))
  const round = (value: unknown) =>
    JSON.stringify(value, (_, v) => (typeof v === 'number' ? Number(v.toFixed(7)) : v))
  assert.equal(round(data), round(old))
}
