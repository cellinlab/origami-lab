import { Vector3 } from 'three'
import { beakSide, material, mm, triangles } from '../models/crane/pattern.ts'
import type { Lesson } from '../lesson.ts'
import report from './report.json' with { type: 'json' }

// +Z orthographic rays, in model mm. No depth bias or face sorting hints.
export function packet(p: Vector3[], x: number, y: number, grid = material) {
  return triangles
    .flatMap(({ ids, face }, index) => {
      const [a, b, c] = ids.map((k) => p[k])
      const side = (u: Vector3, v: Vector3) => (v.x - u.x) * (y - u.y) - (x - u.x) * (v.y - u.y)
      const u = side(b, c),
        v = side(c, a),
        w = side(a, b),
        area = u + v + w
      if (Math.abs(area) < 1e-10 || Math.min(u / area, v / area, w / area) < 1e-7) return []
      const tip = face.facet >= 3 && face.points.some((n) => beakSide(n.local) > 1e-8)
      const uv = grid[ids[0]]
        .clone()
        .multiplyScalar(u / area)
        .addScaledVector(grid[ids[1]], v / area)
        .addScaledVector(grid[ids[2]], w / area)
        .multiplyScalar(mm)
      return [{ uv, z: (u * a.z + v * b.z + w * c.z) / area, index, ids, ...face, tip }]
    })
    .sort((a, b) => b.z - a.z)
}
export function probe(lesson: Lesson, step: number) {
  if (step !== 9 && step !== 17) return
  const [x, y] = step === 9 ? [-7.1, 23.8] : [-41.98, 57.03]
  const stack = packet(lesson.simulate(step), x, y, lesson.grid?.(step))
  const gaps = stack.slice(1).map((b, i) => {
    const a = stack[i]
    return { a, b, delta: a.z - b.z, edge: a.ids.filter((k) => b.ids.includes(k)) }
  })
  if (!gaps.length) return
  const worst = gaps.reduce((a, b) => (a.delta <= b.delta ? a : b))
  return { step, x, y, stack, gaps, worst, short: gaps.filter((g) => g.delta < report.thicknessMm) }
}

// Exact unit-speed neutral line of a single cylindrical crease, in a
// normal section. s is signed material arclength from the crease.
// Parallel offset +/-d/2 is regular throughout the turn iff R>d/2.
export function arcPoint(s: number, theta: number, r: number, offset = 0) {
  if (
    !Number.isFinite(s + theta + r + offset) ||
    r <= Math.abs(offset) ||
    theta < 0 ||
    theta > Math.PI
  )
    throw RangeError('invalid bend')
  const half = (r * theta) / 2
  const a = Math.min(Math.abs(s), half) / r
  const ds = Math.max(0, Math.abs(s) - half)
  return [
    r - (r + offset) * Math.cos(a) + ds * Math.sin(a),
    Math.sign(s) * ((r + offset) * Math.sin(a) + ds * Math.cos(a)),
  ]
}
export function section(
  lesson: Lesson,
  p: Vector3[],
  witness: NonNullable<ReturnType<typeof probe>>,
) {
  const {
    a,
    b,
    edge: [i, j],
  } = witness.worst
  if (witness.worst.edge.length !== 2) return
  const [k, l] = [a, b].map((face) => face.ids.find((v) => v !== i && v !== j)!)
  const rest = lesson.simulate(1)
  function at(q: Vector3[]) {
    const e = q[j].clone().sub(q[i]),
      w = e.length()
    e.normalize()
    let run = Infinity
    function ray(id: number) {
      const v = q[id].clone().sub(q[i]),
        x = v.dot(e)
      v.addScaledVector(e, -x)
      run = Math.min(run, (w * 0.5 * v.length()) / Math.max(x, w - x))
      return v.normalize()
    }
    const theta = Math.PI - ray(k).angleTo(ray(l))
    return { run, theta }
  }
  const { theta } = at(p)
  const { run } = at(rest)
  return { theta, run, i, j }
}

// Check the order of tagged mid-surfaces along the same grid as the solid
// probe. Grazing a thick side face need not intersect its mid-surface.
export function orderMap(lesson: Lesson, step: number) {
  const center = probe(lesson, step)
  if (!center) return
  const expected = step === 9 ? [1, -1] : [1, 2, -2, -1]
  const p = lesson.simulate(step),
    uv = lesson.grid?.(step)
  let covered = 0,
    complete = 0,
    wrong = 0
  for (let dy = -10; dy <= 10; dy++)
    for (let dx = -10; dx <= 10; dx++) {
      const items = packet(p, center.x + dx / 10, center.y + dy / 10, uv)
      if (items.length < 2) continue
      covered++
      const groups = items.map((item) => expected.indexOf(item.f * (item.tip ? 2 : 1)))
      if (groups.some((v, k) => v < 0 || (k > 0 && v < groups[k - 1]))) wrong++
      else if (new Set(groups).size === expected.length) complete++
    }
  return { covered, complete, wrong }
}
