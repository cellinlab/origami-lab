import { billSlope } from '../models/crane/pattern.ts'
import { spinePlane, spineStation } from './spineProbe.ts'
import { drive, knots } from './feed.ts'
import { sourceAt, type Stage, type Point } from './warp.ts'
import { type warpMesh } from './warpMesh.ts'
import { finish } from './tuckMesh.ts'

export const targets = ['41236785', '4123321458766785'] as const
export type Lab = ReturnType<typeof warpMesh> | ReturnType<typeof import('./space.ts').spaceMesh>
// Stabilise the rotating section for both the display and the ray test.
export function sectionFrame(pre: number) {
  const at = drive(pre / knots)
  const o = at.map({ a: 0, b: 0, z: 0 })
  const c = Math.cos(at.phi(0)),
    s = Math.sin(at.phi(0))
  function local(positions: ArrayLike<number>) {
    if (!pre) return positions
    const p = Float64Array.from(positions)
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1] - o.y,
        z = p[i + 2] - o.z
      p[i + 1] = y * c + z * s
      p[i + 2] = z * c - y * s
    }
    return p
  }
  function global(a: number, b: number, z: number) {
    return [a, o.y + b * c - z * s, o.z + b * s + z * c] as const
  }
  return { local, global }
}

export function station(mesh: Lab, end: boolean, pre = 0, staggered: boolean | 'dense' = false) {
  if (!Number.isInteger(pre) || pre < 0 || pre > knots || (end && pre))
    throw RangeError('invalid section')
  const { positions, faces } = mesh.frame(end ? finish : 264 + pre)
  const p = sectionFrame(pre).local(positions)
  const points = mesh.start.rows.slice()
  const fine = end ? mesh.refined() : null
  if (fine)
    for (const [i, j] of fine.parents) {
      const a = points[i],
        b = points[j]
      points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })
    }
  // Test both the old material arm and the actual arm after transport.
  const movedArm = (i: number) => {
    const p = fine!.rows[i]
    const q = mesh.finalShift?.(p[0], p[1])
    return spinePlane.transverse(q ? [q[0], q[1], p[2]] : p)
  }
  const c = Math.hypot(1, billSlope)
  const [A, B] = spineStation
  const min = end ? A - 0.05 : c * 0.1,
    max = end ? A + 0.05 : c * 3.1
  const lower = end ? B - 0.05 : -1e-9,
    upper = end ? B + 0.05 : 1e-9
  const shortlist: number[][] = []
  for (let i = 0; i < faces.length; i += 3) {
    const x = faces[i],
      y = faces[i + 1],
      z = faces[i + 2]
    const a = x * 3,
      b = y * 3,
      d = z * 3
    if (
      Math.min(p[a], p[b], p[d]) > max ||
      Math.max(p[a], p[b], p[d]) < min ||
      Math.min(p[a + 1], p[b + 1], p[d + 1]) > upper ||
      Math.max(p[a + 1], p[b + 1], p[d + 1]) < lower
    )
      continue
    shortlist.push([x, y, z])
  }
  function line(a: number, b: number) {
    type Hit = { depth: number; det: number; arm: number; after: number; source: Point }
    const hits: Hit[] = []
    const shared = new Map<string, Hit[]>()
    let regular = true
    for (const [x, y, z] of shortlist) {
      const i = x * 3,
        j = y * 3,
        k = z * 3
      const u = p[j] - p[i],
        v = p[j + 1] - p[i + 1],
        w = p[k] - p[i],
        q = p[k + 1] - p[i + 1]
      const det = u * q - w * v
      if (!det) continue
      const s = ((a - p[i]) * q - (b - p[i + 1]) * w) / det
      const t = ((b - p[i + 1]) * u - (a - p[i]) * v) / det
      const margin = Math.min(s, t, 1 - s - t)
      if (margin < -1e-10) continue
      const mix = (l: number, m: number, n: number) => (1 - s - t) * l + s * m + t * n
      const raw = (axis: keyof Point) => mix(points[x][axis], points[y][axis], points[z][axis])
      const arm = fine
        ? mix(
            spinePlane.transverse(fine.rows[x]),
            spinePlane.transverse(fine.rows[y]),
            spinePlane.transverse(fine.rows[z]),
          )
        : 0
      const hit = {
        depth: mix(p[i + 2], p[j + 2], p[k + 2]),
        det,
        arm,
        after: fine && mesh.finalShift ? mix(movedArm(x), movedArm(y), movedArm(z)) : arm,
        source: { x: raw('x'), y: raw('y'), z: raw('z') },
      }
      if (margin > 1e-10) hits.push(hit)
      else {
        const edge = [x, y, z].filter((_, i) => [1 - s - t, s, t][i] > 1e-10).sort((a, b) => a - b)
        if (edge.length !== 2) regular = false
        const key = edge.join(',')
        shared.set(key, [...(shared.get(key) ?? []), hit])
      }
    }
    // At B=0 the ray can land exactly on a shared indexed edge.
    // Merge its two incident faces only for a transverse crossing.
    for (const pair of shared.values()) {
      const [x, y] = pair
      if (
        pair.length !== 2 ||
        x.det * y.det <= 0 ||
        Math.abs(x.depth - y.depth) > 1e-8 ||
        Math.hypot(x.source.x - y.source.x, x.source.y - y.source.y, x.source.z - y.source.z) > 1e-8
      )
        regular = false
      hits.push(x)
    }
    hits.sort((x, y) => x.depth - y.depth)
    return { a, b, hits, regular, pre, end }
  }
  // Additional rays between the registration samples, never used
  // to fit the precrease or reverse-fold material maps.
  if (staggered === 'dense') {
    if (!end) throw RangeError('expected terminal section')
    return Array.from({ length: 41 * 41 }, (_, i) =>
      line(A + (Math.floor(i / 41) - 20) * 0.0025, B + ((i % 41) - 20) * 0.0025),
    )
  }
  if (staggered)
    return end
      ? Array.from({ length: 400 }, (_, i) =>
          line(A + (Math.floor(i / 20) - 9.5) * 0.005, B + ((i % 20) - 9.5) * 0.005),
        )
      : Array.from({ length: 200 }, (_, i) => line(c * (0.1 + (i + 0.5) * 0.015), 0))
  return end
    ? Array.from({ length: 121 }, (_, i) =>
        line(A + (Math.floor(i / 11) - 5) * 0.01, B + ((i % 11) - 5) * 0.01),
      )
    : Array.from({ length: 101 }, (_, i) => line(c * (0.1 + i * 0.03), 0))
}

// The extra planar motion preserves the bisector and the cut ray. A
// strain cap e bounds the change in the ratio of distances to them
// by (1+e)/(1-e). Use the nearest allowed angle, including endpoints.
export function requiredShift({ x, y }: Point, sector: number) {
  const a = Math.abs(y)
  if (!(a > 0 && a < x) || sector <= 4 !== y < 0) return Infinity
  const j = sector <= 4 ? 4 - sector : sector - 5
  const theta = Math.atan2(a, x)
  const t = Math.max((j * Math.PI) / 16, Math.min(((j + 1) * Math.PI) / 16, theta))
  const A = a * Math.sin(Math.PI / 4 - t),
    B = (x - a) * Math.SQRT1_2 * Math.sin(t)
  return Math.abs(A - B) / (A + B)
}

export function classify(lines: ReturnType<typeof station>, stage: Stage, active: boolean) {
  const end = stage.frame === finish
  const pre = end ? 0 : Math.min(stage.frame - 264, 384 - stage.frame)
  if (lines.some((v) => v.end !== end || (!end && v.pre !== pre)))
    throw RangeError('material section at wrong frame')
  const prior = stage.seat?.shift ? { ...stage, seat: undefined } : stage
  return lines.map(({ a, b, hits, regular }) => {
    let valid = regular && hits.length % 2 === 0,
      order = '',
      gap = Infinity
    let required = 0
    const sectors = hits.map(({ source }, i) => {
      const mark = sourceAt(prior, source, active)
      if (!end && hits.length === 16)
        required = Math.max(required, requiredShift(mark, Number(targets[0][Math.floor(i / 2)])))
      const { x, y } = stage.seat?.shift?.label(mark) ?? mark
      return 5 + Math.floor((16 * Math.atan2(y, x)) / Math.PI)
    })
    for (let i = 0; i < hits.length; i++) {
      const { depth, det, arm, after } = hits[i]
      if (det * (i % 2 ? 1 : -1) <= 0 || (i && depth <= hits[i - 1].depth)) valid = false
      const sign = i >= 8 && i < 24 ? 1 : -1
      if (end && Math.min(arm * sign, after * sign) <= (spinePlane.radius * Math.PI) / 2)
        valid = false
      if (i % 2 === 0) {
        if (i) gap = Math.min(gap, depth - hits[i - 1].depth)
        order += sectors[i] === sectors[i + 1] ? sectors[i] : '?'
      }
    }
    return {
      a,
      b,
      pre,
      valid,
      order,
      gap,
      required: valid && !end && hits.length === 16 ? required : null,
      match: valid && order === targets[end ? 1 : 0],
    }
  })
}

// The slice uses the displayed Float32 skin triangles themselves.
// A half-open test avoids emitting an indexed seam on both sides.
export function slice(positions: ArrayLike<number>, faces: number[], plane: number) {
  const points: number[] = [],
    owners: number[] = []
  for (let i = 0; i < faces.length; i += 3) {
    let j = faces[i + 2] * 3
    for (let u = i; u < i + 3; u++) {
      const k = faces[u] * 3
      if (positions[j + 1] < plane !== positions[k + 1] < plane) {
        const t = (plane - positions[j + 1]) / (positions[k + 1] - positions[j + 1])
        points.push(
          positions[j] + (positions[k] - positions[j]) * t,
          plane,
          positions[j + 2] + (positions[k + 2] - positions[j + 2]) * t,
        )
        owners.push(faces[i])
      }
      j = k
    }
  }
  return { points, owners }
}
