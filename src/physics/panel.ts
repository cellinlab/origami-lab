import { Vector3 } from 'three'

// Best weighted least-squares rigid motion from planar material coordinates to
// specified midpoints. Only the convex material patch is fitted here.
export function rigidPatch(rest: Vector3[], points: Vector3[], weights: number[]) {
  if (rest.length < 3 || rest.length !== points.length) throw Error('incomplete patch')
  if (weights.length !== rest.length || !weights.every((w) => w > 0 && Number.isFinite(w)))
    throw Error('invalid weights')
  const total = weights.reduce((s, w) => s + w, 0)
  const mean = (p: Vector3[]) =>
    p.reduce((s, v, i) => s.addScaledVector(v, weights[i]), new Vector3()).divideScalar(total)
  const origin = mean(rest),
    center = mean(points)
  const u = rest.map((p) => p.clone().sub(origin))
  const r = points.map((p) => p.clone().sub(center))
  const col = (axis: 'x' | 'y') =>
    r.reduce((s, v, i) => s.addScaledVector(v, (u[i][axis] * weights[i]) / total), new Vector3())
  const a = col('x'),
    b = col('y')
  // Rectangular polar factor H(H^T H)^(-1/2) for H=[a b].
  const det = new Vector3().crossVectors(a, b).length()
  const scale = Math.sqrt(a.lengthSq() + b.lengthSq() + 2 * det)
  if (!(det > 1e-12)) throw Error('rank deficient patch')
  const unit = (p: Vector3, q: Vector3) =>
    p
      .clone()
      .multiplyScalar(q.lengthSq() + det)
      .addScaledVector(q, -p.dot(q))
      .divideScalar(det * scale)
  const x = unit(a, b),
    y = unit(b, a),
    n = new Vector3().crossVectors(x, y)
  const map = (p: Vector3) =>
    center
      .clone()
      .addScaledVector(x, p.x - origin.x)
      .addScaledVector(y, p.y - origin.y)
      .addScaledVector(n, p.z)
  const fitted = rest.map(map)
  const move = Math.max(...fitted.map((v, i) => v.distanceTo(points[i])))
  const rms = Math.sqrt(
    fitted.reduce((s, v, i) => s + weights[i] * v.distanceToSquared(points[i]), 0) / total,
  )
  return { rms, map, move, fitted, x, y, n, a, b, center, r, u }
}
