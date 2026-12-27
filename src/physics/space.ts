import { carrier } from './carrier.ts'
import { kamiGauge } from './kami.ts'
import type { Reform } from './reform.ts'
import { assembly } from './sequence.ts'
import { bow, seatIndex } from './seat.ts'
import { director, transport } from './spineMesh.ts'
import { project, unbase } from './tuck.ts'
import { connect } from './sequenceMesh.ts'
import { neck } from './wrap.ts'
import { tuckPose, openStep, opened, finish } from './tuckMesh.ts'
import type { Point } from './warp.ts'

export const spaceHash = 'db31a6081d693853500788886d6232b2b7a78a59ab6661f14d348f9398ae6ff3'
export const spaceSlipHash = '223cf860df85f36834991f36544776b7a9e21ed6079c35ed2c9ca7499fda157e'
export const balanceHash = '70f5f48de933b8b461fb80100518e2f6d1b38fd674e9d86f3107e212f86aaefd'
export const relaxSlipHash = '7fb6e7ab80752ef4716df6982e2216d766284d9379be1bdb4cc20c501ebc5968'
export const balanceSlipHash = 'c052ad843932f823ca8d4e9d81621bb240577f98bce520e4d9e352f03212123b'
export const pitch = 0.12
const { abs, asin, cos, sin, PI } = Math
// Recenter the old signed depth coordinate and register the packet at
// the same inspection station. This rigid shift provides no strain relief.
export function spaced(flow: Reform, bytes: ArrayBuffer): Reform {
  const scale = 0.94
  const alt = carrier(flow, bytes, scale)
  return {
    ...alt,
    pitch,
    wrap: (k) => {
      const map = alt.wrap(k)
      return (u, l, v) => {
        const [x, y, z] = map(u, l, v + 1.5 * pitch - 0.126)
        return [x + 1.5 * pitch - scale * 0.126 - (k / 60) * 0.1, y - (k / 60) * 0.095, z] as const
      }
    },
  }
}

// Straight rulings and all band tangencies are explicit mesh lines.
// This includes the reverse arc and bridge at the base of the precrease.
function chart() {
  const pattern = neck(pitch, true)
  const { L, M, N } = bow(24, pitch)
  const raw: Point[] = []
  const rings = Array.from({ length: 214 }, (_, i) => (i <= 180 ? 3 + 0.15 * i : 30 + (i - 180)))
  let w = 0
  for (const r of rings) {
    const { cuts } = pattern.ring(r)
    const t = [0]
    for (let j = 0; j < 8; j++) {
      const x = cuts[j],
        y = cuts[j + 1],
        u = (j * PI) / 32
      if (x >= y) throw Error('band overlap')
      if (j === 0) {
        let lo = 0
        for (const [hi, n] of [
          [L, 5],
          [M, 4],
          [N, 16],
          [r * sin(y), 3],
        ]) {
          if (hi <= lo) throw Error('bridge exceeds center band')
          for (let i = 1; i <= n; i++) t.push(asin((lo + ((hi - lo) * i) / n) / r))
          lo = hi
        }
      } else {
        const n = j % 2 ? 16 : 10
        for (let i = 1; i <= n; i++)
          t.push(
            j % 2
              ? x + ((y - x) * i) / n
              : u + asin((1 - i / n) * sin(x - u) + (i / n) * sin(y - u)),
          )
      }
    }
    w = t.length * 2 - 1
    for (let i = 1 - t.length; i < t.length; i++)
      raw.push({ x: r * cos(t[abs(i)]), y: Math.sign(i) * r * sin(t[abs(i)]), z: kamiGauge / 2 })
  }
  const faces = connect(rings.length - 1, w)
  return { faces, rows: raw.concat(raw.map((q) => ({ ...q, z: -q.z }))) }
}
export function spaceMesh(flow: Reform) {
  if (flow.pitch !== pitch) throw Error('expected wide carrier')
  const { rows, faces } = chart()
  const count = rows.length
  const open = assembly(openStep, pitch).at
  const samples = rows.map((v) => director(v, undefined, open))
  const fine = {
    faces,
    count,
    rows: rows.map((d) => {
      const v = open(d.x, d.y, d.z)
      return unbase(v.a, v.b, v.z)
    }),
    parents: [] as [number, number][],
  }
  function initial(i: number, rejected = false) {
    if (!Number.isInteger(i) || i < 0 || i > 228) throw RangeError('precrease')
    const pos = new Float32Array(3 * count)
    if (i <= openStep) {
      const a = assembly(i, pitch)
      for (let j = 0; j < count; j++) {
        const d = rows[j],
          v = a.at(d.x, d.y, d.z)
        pos.set([v.a, v.b, v.z], 3 * j)
      }
    } else {
      const a = bow(i - openStep, pitch, rejected)
      for (let j = 0; j < count; j++) {
        const v = a.at(rows[j])
        pos.set([v.x, v.y, v.z], 3 * j)
      }
    }
    return pos
  }
  function turn(step: number) {
    if (step === 0) return initial(openStep)
    const pos = new Float32Array(3 * count)
    const m = flow.wrap(step)
    for (let j = 0; j < count; j++) pos.set(project(...transport(m, samples[j], kamiGauge)), 3 * j)
    return pos
  }
  function frame(k: number) {
    const { part, step } = tuckPose(k)
    const i = seatIndex(k)
    const positions = part === 'tuck' ? turn(step) : initial(i ? openStep + i : step)
    return { positions, faces, labels: null }
  }
  return {
    start: { rows, faces, count },
    refined: () => fine,
    finalShift: undefined,
    initial,
    turn,
    frame,
    opened,
    finish,
  }
}

// At closure the nearest points lie on the first reverse arc and on
// the outside of the second return. Check that the common normal
// actually falls within the short arc before using the circle formula.
export function clearance(rejected = false) {
  const arc = bow(24, pitch, rejected)
  const axial = arc.joint[1] + arc.r
  const angle = Math.atan2(pitch, axial)
  if (angle <= 0 || angle >= arc.a) throw Error('closest point off arc')
  return { arc, angle, gap: Math.hypot(pitch, axial) - arc.r - pitch / 2 - kamiGauge }
}
