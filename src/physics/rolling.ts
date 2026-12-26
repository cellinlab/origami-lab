import { Vector2, Vector3 } from 'three'
import { mm, triangles } from '../models/crane/pattern.ts'
import type { Lesson } from '../lesson.ts'
import { readTrajectory, strainField, verifyHash, interval } from './playback.ts'
import report from './rolling.json' with { type: 'json' }
import seedReport from './report.json' with { type: 'json' }

// U(t) maps the moving mesh to one persistent square. Fixed ink coordinates
// can change triangles. Keep x,y in pattern units, converting at the I/O edge.
export async function readRolling(seed: ArrayBuffer, patch: ArrayBuffer, lesson: Lesson) {
  const { times, pose: fixed } = await readTrajectory(seed, lesson)
  const n = lesson.material.length
  const step = n * 28
  if (patch.byteLength !== times.length * step || report.seedHash !== seedReport.sha256)
    throw Error('incompatible rolling stream')
  await verifyHash(patch, report.sha256)
  const view = new DataView(patch)
  const xyz = seed.slice(0)
  const world = new Uint8Array(xyz)
  for (let j = 0; j < times.length; j++)
    world.set(new Uint8Array(patch, j * step, 12 * n), j * (8 + 12 * n) + 8)
  const { pose } = await readTrajectory(xyz, lesson, report.worldHash)
  function grid(t: number) {
    const { a, b, u } = interval(times, t)
    function coord(j: number, k: number, axis: 'x' | 'y') {
      return view.getFloat64(j * step + 12 * n + k * 16 + (axis === 'y' ? 8 : 0), true) / mm
    }
    return lesson.material.map((_, k) => {
      const point = (axis: 'x' | 'y') => (1 - u) * coord(a, k, axis) + u * coord(b, k, axis)
      return new Vector2(point('x'), point('y'))
    })
  }
  const strain = (points: Vector3[], t: number) => {
    const rest = grid(t).map((q) => new Vector3(q.x * mm, q.y * mm, 0))
    return strainField(lesson, rest)(points)
  }
  return { times, pose, grid, fixed, strain }
}

// Follow the same mark on the original square, independently of sampling nodes.
export function traceMark(markMm: Vector2, grid: Vector2[], world: Vector3[]) {
  const mark = markMm.clone().divideScalar(mm)
  for (const {
    ids: [i, j, k],
  } of triangles) {
    const a = grid[i],
      u = grid[j].clone().sub(a),
      v = grid[k].clone().sub(a),
      d = mark.clone().sub(a)
    const det = u.cross(v)
    if (det <= 0) throw Error('inverted material map')
    const x = d.cross(v) / det,
      y = u.cross(d) / det
    if (Math.min(x, y, 1 - x - y) < -1e-8) continue
    return world[i]
      .clone()
      .multiplyScalar(1 - x - y)
      .addScaledVector(world[j], x)
      .addScaledVector(world[k], y)
  }
  throw RangeError('mark outside paper')
}
