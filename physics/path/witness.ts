import { Vector3 } from 'three'
import type { Sheet } from '../../src/physics/body.ts'

// At a shared edge the same thickness vector must have projection at
// least h onto both adjacent normals. Cauchy on their sum bounds its
// length from below, irrespective of the chosen internal triangulation.
export function minimumRatio(dot: number) {
  if (!Number.isFinite(dot) || dot < -1 - 1e-12 || dot > 1 + 1e-12)
    throw RangeError('invalid normal pair')
  return Math.sqrt(2 / (1 + Math.max(-1, Math.min(dot, 1))))
}
export function hingeList(b: Sheet) {
  const pending = new Map<number, number>()
  const hinges: number[][] = []
  for (let k = 0; k < b.faces.length; k++) {
    const f = b.faces[k]
    for (let j = 0; j < 3; j++) {
      const i = f[j],
        l = f[(j + 1) % 3]
      const other = pending.get(l * b.count + i)
      if (other === undefined) pending.set(i * b.count + l, k)
      else hinges.push([other, k, i, l])
    }
  }
  return hinges
}
export function creaseCheck(b: Sheet) {
  const hinges = hingeList(b)
  const normals = b.faces.map(() => new Vector3())
  let dot = 1
  const peak = { frame: -1, edge: [-1, -1], angle: 0, minimum: 1, measured: 1 }
  return (sheet: Sheet, k: number) => {
    const { x, d } = sheet
    const side = new Vector3()
    for (let j = 0; j < normals.length; j++) {
      const [a, b, c] = sheet.faces[j]
      normals[j].subVectors(x[b], x[a]).cross(side.subVectors(x[c], x[a])).normalize()
    }
    for (const [a, b, i, j] of hinges) {
      const value = normals[a].dot(normals[b])
      if (value >= dot) continue
      dot = value
      peak.frame = k
      peak.edge = [i, j]
      peak.angle = (Math.acos(dot) * 180) / Math.PI
      peak.minimum = minimumRatio(dot)
      peak.measured = (Math.min(d[i].length(), d[j].length()) * 2) / 0.071
    }
    return peak
  }
}

// Track slope along the same strip of original paper even when
// the fitted crease migrates away from the ideal panel boundary.
export function vectors(faces: Sheet['faces'], u: Vector3[], x: Vector3[]) {
  const mark = (distance: number) => {
    const p = new Vector3(-distance, 0, 0)
    for (const [i, j, k] of faces) {
      const a = u[i],
        b = u[j],
        c = u[k]
      const det = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      if (Math.abs(det) < 1e-12) continue
      const s = ((p.x - a.x) * (c.y - a.y) - (p.y - a.y) * (c.x - a.x)) / det
      const t = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / det
      if (Math.min(s, t, 1 - s - t) >= -1e-9)
        return x[i]
          .clone()
          .multiplyScalar(1 - s - t)
          .addScaledVector(x[j], s)
          .addScaledVector(x[k], t)
    }
    throw Error('ink mark not found')
  }
  return [mark(100).sub(mark(90)), mark(75).sub(mark(50))]
}
export function heading(faces: Sheet['faces'], u: Vector3[], x: Vector3[]) {
  const [tip, neck] = vectors(faces, u, x).map((v) => (Math.atan2(v.y, -v.x) * 180) / Math.PI)
  return { tip, neck, relative: neck - tip }
}
