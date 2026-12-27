// Installed B10. Rotor parts are in shaft coordinates. Everything else
// is fixed to the bed or translates in the machine's global frame.
import { kamiGauge } from '../physics/kami.ts'
import { Vector3 as V } from 'three'
import { grips, rig, fingerParts, rotating } from './turnover.ts'
import type { Part, XYZ } from './machine.ts'
import { type Form, sequence, lastKnot, station, foldedAt } from './preform.ts'
import type { FormSheet } from './preformSheet.ts'

import response from './deflection.json' with { type: 'json' }
import first from '../physics/kami.json' with { type: 'json' }
const fixedAt = response.count - response.spans - first.count
export const frontGuide = 60.5
export const frontRod = 37
export const relief = 0.005
export function closingStop(i: number) {
  const q = sequence[foldedAt]
  return {
    ...q,
    k: q.k + i,
    jawK: q.jawK + (i > fixedAt + response.spans ? i : Math.min(i, fixedAt)),
  }
}
const n = 225,
  N = n * n
function targets(v: Float64Array) {
  return grips.flatMap(({ row, col, wing, open }) =>
    [-1, 1].map((side) => {
      const j = side > 0 ? row * n + col : col * n + row
      const a = new V().fromArray(v, 3 * j),
        b = new V().fromArray(v, 3 * (j + N))
      const normal = a.clone().sub(b).normalize()
      if (normal.z < 0) normal.negate()
      const point = a.clone().lerp(b, 0.5)
      const ends = [-1, 1].map((sign) =>
        point.clone().addScaledVector(normal, sign * (rig.ball + kamiGauge / 2)),
      )
      return { point, ends, wing, side, open }
    }),
  )
}
export function bridge(sheet: FormSheet) {
  const cache = new Map<number, ReturnType<typeof targets>>()
  function hands(k: number) {
    if (!cache.has(k)) cache.set(k, targets(sheet.skin(lastKnot + k)))
    return cache.get(k)!
  }
  // Interpolate between complete endpoint poses, including the empty
  // return of all four guides. Do not interpolate normals or bend rods.
  function pose(q: Form) {
    return hands(q.jawK).map((h) => ({
      ...h,
      ends: h.ends.map((p, i) => {
        const v = p.clone()
        // The curved underside approaches the hard core during the extended
        // closure. Relieve only the two lower wing pads, along their normals.
        if (!i && h.wing && q.jawK > 126)
          v.addScaledVector(
            p.clone().sub(h.point).normalize(),
            relief * Math.min(1, (q.jawK - 126) / 40),
          )
        v.z += (i ? 1 : -1) * h.open * (h.wing ? Math.max(q.rearOpen, q.spread) : q.spread)
        v.x +=
          h.side *
          (rig.withdraw - Math.abs(h.point.x)) *
          (h.wing ? Math.max(q.rearOut, q.outside) : q.outside)
        return v
      }),
    }))
  }
  function parts(t: number, closing?: number) {
    if (closing !== undefined && t !== foldedAt) throw Error('B10 shaft must be locked')
    const at = closing ?? t
    const stop = (i: number) => (closing === undefined ? sequence[i] : closingStop(i))
    const a = stop(Math.floor(at)),
      b = stop(Math.ceil(at)),
      f = at % 1
    const left = pose(a),
      right = pose(b)
    const jaws = left.map((h, i) => ({
      ...h,
      point: h.point.clone().lerp(right[i].point, f),
      ends: h.ends.map((p, j) => p.lerp(right[i].ends[j], f)),
    }))
    const list = fingerParts(jaws, frontRod, frontGuide)
    function add(
      group: string,
      id: string,
      center: XYZ,
      size: XYZ,
      paint: string,
      shape: Part['shape'] = 'box',
    ) {
      list.push({ id: group + '-' + id, group, center, size, paint, shape })
    }
    const cart = a.cart + (b.cart - a.cart) * f,
      shoe = a.shoe + (b.shoe - a.shoe) * f,
      split = a.split + (b.split - a.split) * f
    const z = a.axis + (b.axis - a.axis) * f,
      y = a.receiver + (b.receiver - a.receiver) * f
    // The guided carriage bridges over both of the existing central tools.
    for (const s of [-1, 1]) {
      add('arch', 'foot' + s, [s * 39, 145, 20], [12, 26, 8], 'teal')
      add('arch', 'column' + s, [s * 39, 145, 130], [10, 20, 212], 'ivory')
      add('turn-cradle', 'rail' + s, [s * rig.rail, 19.5, 0], [8, 115, 8], 'slate')
    }
    add('arch', 'lift', [0, 124, z], [88, 22, 16], 'teal')
    add('arch', 'axle', [0, 99, z], [14, 28, 14], 'steel', 'wheel')
    add('turn-cradle', 'cross', [0, 81, 0], [156, 8, 12], 'teal')
    // Side-mounted slide carries a fork over the parked props. Both
    // front and rear cups move together, outside the spin envelope.
    add('fork', 'base', [38, 186, 32], [10, 22, 32], 'teal')
    add('fork', 'guide', [38, 186, 55], [10, 22, 14], 'slate')
    add('fork', 'beam', [30, y + 152 + split, 55], [6, 144, 12], 'steel')
    add('fork', 'pilot', [30, y + 71 + split, 55], [4, 18, 4], 'orange', 'wheel')
    const first = list.length
    add('fork', 'cassette', [30, y + 20, 55], [6, 120, 12], 'steel')
    for (const j of [0, 1]) {
      const cy = y + (j ? rig.rearY : rig.frontY)
      const drop = a.drop + (b.drop - a.drop) * f
      const top = station.land - rig.landZ + (j ? 38.5 : 60.7 - drop)
      const fixedTop = j ? top : 106.7
      // Expand the sliding sole down by 1 mm, flush to the magnetic deck insert.
      add('fork', 'sole' + j, [30, cy + (j ? -10 : 10), 47 - shoe / 2], [6, 30, 4 + shoe], 'orange')
      add('fork', 'upright' + j, [30, cy, 74], [6, 8, 26], 'teal')
      add('fork', 'cross' + j, [14, cy, 89], [38, 8, 4], 'steel')
      add('fork', 'stem' + j, [0, cy, (fixedTop + 91) / 2], [8, 8, fixedTop - 91], 'teal', 'round')
      // The hidden part of the 15.7 mm piston rides inside the sleeve.
      if (!j)
        add(
          'fork',
          'piston',
          [0, cy, (fixedTop + top) / 2],
          [6, 6, top - fixedTop],
          'steel',
          'round',
        )
      const h = j ? 6.5 : 8,
        w = j ? 4 : 8
      add(j ? 'catch' : 'socket', 'cup', [0, cy, top + h / 2], [w, w, h], 'dark', 'round')
    }
    for (const part of list.slice(first)) part.center[0] += cart
    return list
  }
  return { parts, pose }
}
export function installedWorld(p: Part, q: Form): Part {
  if (!rotating(p)) return p
  const v = new V(...p.center).applyAxisAngle(new V(0, 1, 0), q.angle)
  v.z += q.axis
  return { ...p, center: v.toArray() }
}

// Screening only: a rigid guide at its forward edge. Move both head
// masses to the free end and to the full lateral offset. For torsion,
// retain only the annular core inscribed in the 6 x 12 steel strip.
export function forkFlex(headGrams = 30, grammage = 65, E = 200000, G = 77000) {
  if (
    ![headGrams, grammage, E, G].every(Number.isFinite) ||
    headGrams < 0 ||
    grammage <= 0 ||
    E <= 0 ||
    G <= 0
  )
    throw RangeError('fork load')
  const span = 175 - -40,
    arm = 30,
    w = 6,
    h = 12
  // Full steel soles at the free end, centred on the beam. Assume
  // a preloaded joint and conservatively extend the pilot bore throughout.
  const soles = 2 * 6 * 30 * 5 * 7.85e-6 * 9.80665
  const load = ((2 * headGrams + grammage * 0.15 ** 2) * 9.80665) / 1000
  const weight = 7.85e-6 * w * h * 9.80665
  const inertia = (w * h ** 3) / 12 - (Math.PI * 2.05 ** 4) / 4,
    torsion = (Math.PI * ((w / 2) ** 4 - 2.05 ** 4)) / 2
  const bend = (((load + soles) * span ** 3) / 3 + (weight * span ** 4) / 8) / (E * inertia)
  const twist = (load * arm * span) / (G * torsion)
  return {
    span,
    arm,
    load,
    soles,
    headGrams,
    grammage,
    E,
    G,
    bend,
    twist,
    total: bend + arm * twist,
  }
}
