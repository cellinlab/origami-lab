import { Vector3 } from 'three'
import type { Lesson } from '../lesson.ts'
import report from './report.json' with { type: 'json' }

export async function verifyHash(buffer: ArrayBuffer, expected: string) {
  if (!globalThis.crypto?.subtle) throw Error('secure context required')
  const hash = await crypto.subtle.digest('SHA-256', buffer)
  if (
    Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('') !== expected
  )
    throw Error('stale or corrupt trajectory')
}
export function interval(times: number[], t: number) {
  if (!Number.isFinite(t) || t < 1 || t > times.at(-1)!) throw new RangeError('outside playback')
  let a = 0,
    b = times.length - 1
  while (a + 1 < b) {
    const m = (a + b) >> 1
    if (times[m] > t) b = m
    else a = m
  }

  return { a, b, u: (t - times[a]) / (times[b] - times[a]) }
}
export async function readTrajectory(
  buffer: ArrayBuffer,
  lesson: Lesson,
  expected = report.sha256,
) {
  const n = lesson.material.length
  const stride = 8 + 12 * n
  const frames = 1 + report.adjusted.reduce((s, r) => s + r.intervals, 0)
  if (buffer.byteLength !== frames * stride) throw Error('invalid size')
  const data = new DataView(buffer)
  const times = Array.from({ length: frames }, (_, i) => data.getFloat64(i * stride, true))
  if (
    times[0] !== 1 ||
    times.at(-1) !== lesson.steps.length ||
    times.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= times[i - 1]))
  )
    throw Error('invalid times')
  await verifyHash(buffer, expected)
  function pose(t: number) {
    const { a, b, u } = interval(times, t)
    // Linear segments exactly match the CCD motion. Keep model positions in
    // Float64 until the final GPU upload. No Catmull-Rom or easing here.
    const coord = (i: number) =>
      (1 - u) * data.getFloat32(a * stride + i, true) + u * data.getFloat32(b * stride + i, true)
    return lesson.material.map(
      (_, i) => new Vector3(coord(8 + 12 * i), coord(12 + 12 * i), coord(16 + 12 * i)),
    )
  }
  return { times, pose }
}

export function strainField(lesson: Lesson, rest = lesson.simulate(1)) {
  const faces = lesson.triangles.map(({ ids: [a, b, c] }) => {
    const u = rest[b].clone().sub(rest[a]),
      v = rest[c].clone().sub(rest[a])
    const skew = u.dot(v) / u.lengthSq()
    return { a, b, c, w: u.length(), h: v.addScaledVector(u, -skew).length(), skew }
  })
  const u = new Vector3(),
    v = new Vector3()
  return (points: Vector3[]) =>
    faces.map(({ a, b, c, w, h, skew }) => {
      u.subVectors(points[b], points[a])
      v.subVectors(points[c], points[a]).addScaledVector(u, -skew).divideScalar(h)
      u.divideScalar(w)
      const x = u.lengthSq(),
        y = v.lengthSq()
      const mid = (x + y) / 2,
        r = Math.hypot((x - y) / 2, u.dot(v))
      return Math.max(Math.sqrt(mid + r) - 1, 1 - Math.sqrt(Math.max(0, mid - r)))
    })
}
