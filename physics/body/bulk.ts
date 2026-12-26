import { Vector3 } from 'three'
import type { Sheet } from '../../src/physics/body.ts'

type Basis = [Vector3, Vector3, Vector3]
type Range = [number, number]

// Eigenvalue extrema of (A^T B + B^T A)/2. Use the trace-free part
// so the isotropic case is well-conditioned as the spread goes to zero.
export function spectrum(a: Basis, b: Basis): Range {
  const cross = (i: number, j: number) => (a[i].dot(b[j]) + a[j].dot(b[i])) * 0.5
  const xx = cross(0, 0),
    yy = cross(1, 1),
    zz = cross(2, 2)
  const xy = cross(0, 1),
    xz = cross(0, 2),
    yz = cross(1, 2)
  const q = (xx + yy + zz) / 3
  const x = xx - q,
    y = yy - q,
    z = zz - q
  const p = Math.sqrt((x * x + y * y + z * z + 2 * (xy * xy + xz * xz + yz * yz)) / 6)
  if (p === 0) return [q, q]
  const det = x * y * z + 2 * xy * xz * yz - x * yz * yz - y * xz * xz - z * xy * xy
  const angle = Math.acos(Math.min(1, Math.max(-1, det / (2 * p * p * p)))) / 3
  return [q + 2 * p * Math.cos(angle + (2 * Math.PI) / 3), q + 2 * p * Math.cos(angle)]
}

// A fixed reference tetrahedron gives an affine F(t). The maximum
// singular value is convex. For compression, bound the minimum eigenvalue
// of F^T F by those of its three quadratic Bernstein coefficients.
export function bound(a: Basis, b: Basis): Range {
  const [l, h] = spectrum(a, a),
    [r, k] = spectrum(b, b)
  const lower = (a: Basis, b: Basis, l: number, r: number, depth = 0): number => {
    const mid = spectrum(a, b)[0]
    if (mid >= Math.min(l, r) - 1e-7 && mid > 0) return Math.min(l, r, mid)
    if (depth > 20) throw Error('uncertain solid compression')
    const c = a.map((v, i) => v.clone().lerp(b[i], 0.5)) as Basis
    const t = spectrum(c, c)[0]
    return Math.min(lower(a, c, l, t, depth + 1), lower(c, b, t, r, depth + 1))
  }
  if (!(l > 0 && r > 0)) throw Error('degenerate deformation')
  return [Math.sqrt(lower(a, b, l, r)), Math.sqrt(Math.max(h, k))]
}

// All three tetrahedra in the prism have a vertical material edge. From
// one end of this edge, take the horizontal basis vectors to the adjacent
// corners on their respective skins, then invert their original XY matrix.
export function volumeStrain(
  a: Sheet,
  b: Sheet,
  exposure?: (size: number, min: number, max: number) => void,
) {
  if (a.u.some((u, i) => !u.equals(b.u[i]))) throw Error('material coordinates changed')
  let min = 1,
    max = 1,
    vol = 0
  const high = [0, 0]
  const peaks = [0, 0]
  const corners = [0, 0]
  for (let m = 0; m < a.faces.length; m++) {
    const f = [...a.faces[m]].sort((x, y) => x - y)
    for (let j = 0; j < 3; j++) {
      const i = f[j],
        u = f[(j + 1) % 3],
        v = f[(j + 2) % 3]
      const p = a.u[u].clone().sub(a.u[i]),
        q = a.u[v].clone().sub(a.u[i])
      const det = p.x * q.y - q.x * p.y
      const size = (Math.abs(det) * 0.071) / 6
      vol += size
      const basis = (s: Sheet): Basis => {
        const edge = (k: number) =>
          s.x[k]
            .clone()
            .sub(s.x[i])
            .addScaledVector(s.d[k].clone().sub(s.d[i]), k < i ? 1 : -1)
        const e = edge(u),
          g = edge(v)
        return [
          e.clone().multiplyScalar(q.y).addScaledVector(g, -p.y).divideScalar(det),
          g.clone().multiplyScalar(p.x).addScaledVector(e, -q.x).divideScalar(det),
          s.d[i].clone().multiplyScalar(2 / 0.071),
        ]
      }
      const l = basis(a),
        r = basis(b)
      const [x, y] = bound(l, r)
      exposure?.(size, x, y)
      min = Math.min(x, min)
      max = Math.max(y, max)
      for (const [t, F] of [l, r].entries()) {
        const [x, y] = spectrum(F, F)
        if (Math.sqrt(y) > peaks[t]) {
          peaks[t] = Math.sqrt(y)
          corners[t] = m * 3 + j
        }
        if (x < 0.75 ** 2 || y > 1.25 ** 2) high[t] += size
      }
    }
  }
  if (Math.abs(vol - 150 * 150 * 0.071) > 1e-7) throw Error('reference volume')
  return { min, max, peaks, corners, high }
}
