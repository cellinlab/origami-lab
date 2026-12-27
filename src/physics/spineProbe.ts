import { Vector3 } from 'three'
import { returnMarks as marks } from './returnMarks.ts'
import { director, transport } from './spineMesh.ts'
import { type Local, angles, project } from './tuck.ts'
import { spine, movingBand } from './spine.ts'
import { gauge, screen } from './prefold.ts'
import { assembly, straight, perTurn } from './sequence.ts'
import { inclination, increments, tuckPose } from './tuckMesh.ts'
import { strips } from './tuckSlip.ts'

export const spineStation = [1.95, -1.27] as const
const end = spine(Math.PI / 2)
export const spinePlane = {
  transverse: ([u, l]: Local) => end.transverse(u, l),
  radius: movingBand.radius,
}
export function spineGauges(i: number, thickness = gauge) {
  if (!Number.isInteger(i) || i < 0 || i > increments) throw RangeError('spine measurement')
  const h = inclination(i)
  const { param } = spine(h)
  return strips.map(({ width }, j) => {
    const l = j === 0 ? 6 : -6
    const arc = param(l).W
    const k = h / arc
    return { l, width, k, arc, stretch: (k * thickness) / 2, turn: j === 0 ? angles(h).turn : 0 }
  })
}

// On each far patch the director, axial and transverse directions form
// a cylindrical frame. The two rotating columns differ by at most
// |Δturn| + |u Δk| in norm before stretching. Bound the third by |Δturn|.
// J(t)^T J(t) is the linear blend of endpoint metrics minus
// t(1-t) (J1-J0)^T(J1-J0) for the linear sweep between poses.
export function patchBounds(thickness = gauge) {
  const history = Array.from({ length: increments + 1 }, (_, i) => spineGauges(i, thickness))
  return strips.map((_, j) => {
    let min = 1,
      max = 1,
      wall = 1
    for (let i = 1; i <= increments; i++) {
      const a = history[i - 1][j],
        b = history[i][j]
      if (Math.min(a.arc, b.arc) <= b.width) throw Error('patch crosses spine tangent')
      const q = Math.max(a.stretch, b.stretch)
      const delta = Math.abs(a.turn - b.turn)
      const angle = delta + b.width * Math.abs(a.k - b.k)
      const diff = Math.abs(a.stretch - b.stretch) + (1 + q) * angle
      const loss = (angle ** 2 + delta ** 2 + diff ** 2) / 4
      min = Math.min(min, Math.sqrt((1 - q) ** 2 - loss))
      max = Math.max(max, 1 + q)
      wall = Math.min(wall, Math.sqrt(1 - angle ** 2 / 4))
    }
    return { min, max, wall, passes: min >= 1 - screen && max <= 1 + screen }
  })
}

// Two fixed material marks on the second return, chosen by the final
// frame scan. Follow the same marks through time, not a moving maximum.
const backMark = 0,
  frontMark = 1
type Sample = (x: number, y: number, z: number) => Local
export function readMarks(sample: Sample, thickness = gauge) {
  function at(j: number, z: number) {
    const { x, y } = marks[j],
      eps = 1e-5
    function point(dx: number, dy: number) {
      return new Vector3(...sample(x + dx, y + dy, z))
    }
    const a = point(eps, 0)
      .sub(point(-eps, 0))
      .divideScalar(2 * eps)
    const b = point(0, eps)
      .sub(point(0, -eps))
      .divideScalar(2 * eps)
    const m = 0.5 * (a.lengthSq() + b.lengthSq()),
      g = 0.5 * Math.hypot(a.lengthSq() - b.lengthSq(), 2 * a.dot(b))
    return { pos: point(0, 0), short: Math.sqrt(m - g), long: Math.sqrt(m + g) }
  }
  const bottom = at(backMark, -thickness / 2),
    top = at(frontMark, thickness / 2)
  return {
    points: [bottom.pos, top.pos],
    compression: Math.max(0, 1 - bottom.short),
    extension: Math.max(0, top.long - 1),
  }
}

export function oldTurn(i: number, thickness = gauge) {
  const { map } = spine(inclination(i))
  return readMarks((x, y, z) => transport(map, director({ x, y, z }), thickness), thickness)
}

// Return the two probes in the same coordinates as the drawn mesh.
// Omit the Eulerian precrease. Its tangential feed is not given by
// following a vertex. The precrease unwinds to the very same labels.
export function traceReturn(frame: number, thickness = gauge) {
  const { part, step } = tuckPose(frame)
  if (part === 'second' && frame !== straight) return null
  if (part !== 'tuck') {
    const { at } = assembly(frame === straight ? perTurn * 7 : step)
    return readMarks((x, y, z) => {
      const p = at(x, y, z)
      return [p.a, p.b, p.z]
    }, thickness)
  }
  const result = oldTurn(step, thickness)
  return { ...result, points: result.points.map((p) => new Vector3(...project(p.x, p.y, p.z))) }
}

// For a mark inside the returning band the two adjacent knots have
// the same axial tangent. Interpolate the transverse tangent as a vector,
// including its rotation. This is the material map, not a shell edge.
export function returnOnset(thickness = gauge) {
  const turn = assembly(perTurn + 1).plus[2]
  function at(j: number, z: number) {
    const { x, y } = marks[j]
    const s = turn.nx * x + turn.ny * y - turn.lo
    if (!(s > 0 && s < turn.w)) throw Error('mark left the returning band')
    const ratio = 1 - z * turn.k,
      angle = s * turn.k
    const dx = ratio * Math.cos(angle) - 1,
      dy = ratio * Math.sin(angle)
    const sign = Math.sign(z)
    if (sign * dx <= 0 || sign * (dx + dx * dx + dy * dy) <= 0 || Math.abs(1 - ratio) <= screen)
      throw Error('expected a monotone crossing')
    let lo = 0,
      hi = 1
    for (let n = 0; n < 42; n++) {
      const t = (lo + hi) / 2
      if (sign * (Math.hypot(1 + t * dx, t * dy) - 1) > screen) hi = t
      else lo = t
    }
    return hi
  }
  return { back: at(backMark, -thickness / 2), front: at(frontMark, thickness / 2) }
}
