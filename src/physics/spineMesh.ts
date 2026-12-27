import { assembly } from './sequence.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { type Local, project, unbase } from './tuck.ts'
import { openStep, refine, inclination, increments } from './tuckMesh.ts'
import { gauge } from './prefold.ts'
import { spine, movingBand, type Band } from './spine.ts'
const defaultOpen = assembly(openStep).at

type BasePoint = { x: number; y: number; z: number }
type MapPoint = ReturnType<typeof spine>['map']
export type WrapMap = (step: number) => MapPoint
function difference(a: Local, b: Local): Local {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function offset(a: Local, b: Local, d: number): Local {
  return [a[0] + b[0] * d, a[1] + b[1] * d, a[2] + b[2] * d]
}

// In the open pose each depth line is affine. For a mesh vertex anchor
// it at the inherited point of the old triangulation. For strain analysis
// use the exact analytical point on the original material chart.
export function director({ x, y, z }: BasePoint, anchor?: Local, open = defaultOpen) {
  function at(d: number) {
    const p = open(x, y, d)
    return unbase(p.a, p.b, p.z)
  }
  const mid = at(0),
    n = difference(at(1), mid)
  return { point: anchor ? offset(anchor, n, -z) : mid, n, z }
}

// At the six old returns, the sheet normal is not the carrier normal.
// Blend a co-rotating frame with the transported through-line, and
// normalize once for the entire depth column. This kinematic choice
// permits shear. It fixes the distance between paired material marks.
export function transport(
  map: MapPoint,
  sample: ReturnType<typeof director>,
  thickness = gauge,
): Local {
  const half = thickness / 2
  const { point, n, z } = sample,
    [u, l, v] = point,
    [a, b, c] = n
  if (Math.abs(a) + Math.abs(b) < 1e-12) return map(u, l, v + c * z)
  const mid = map(...point)
  if (z === 0) return mid
  const normal = difference(map(u, l, 1), map(u, l, 0))
  const chord = difference(map(u + half, l, 0), map(u - half, l, 0))
  const dot = normal[0] * chord[0] + normal[1] * chord[1] + normal[2] * chord[2]
  const e = offset(chord, normal, -dot)
  const length = Math.hypot(...e)
  const line = difference(map(...offset(point, n, half)), map(...offset(point, n, -half)))
  function component(j: number) {
    const k = (j + 1) % 3,
      r = (j + 2) % 3
    const rotated = (a * e[j] + b * (normal[k] * e[r] - normal[r] * e[k])) / length + c * normal[j]
    return rotated + line[j] / thickness
  }
  const dir: Local = [component(0), component(1), component(2)]
  return offset(mid, dir, z / Math.hypot(...dir))
}

export function spineMesh(
  previous = sequenceMesh(),
  fine = true,
  band: Band = movingBand,
  thickness = gauge,
  wrap?: WrapMap,
) {
  if (!(thickness > 0 && Number.isFinite(thickness))) throw RangeError('paper thickness')
  // Keep the inherited in-plane material labels. Rebuild the two skins
  // at the open handoff before refinement, including both cut rims.
  const points = previous.raw.map(({ x, y, z }) => ({ x, y, z: (Math.sign(z) * thickness) / 2 }))
  const initial = previous.first.frame(openStep)
  if (thickness !== gauge)
    points.forEach(({ x, y, z }, i) => {
      const q = defaultOpen(x, y, z)
      initial.set([q.a, q.b, q.z], 3 * i)
    })
  const data = refine(initial, previous.first.faces, fine ? 0.12 : Infinity, {
    across: 5.75,
    along: 5.5,
    until: -10,
  })
  const { rows, init } = data

  for (const [i, j] of data.parents) {
    const a = points[i],
      b = points[j]
    points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })
  }
  const samples = points.map((p, i) => director(p, rows[i]))
  return {
    ...data,
    count: rows.length,
    steps: increments,
    frame(i: number, motion: WrapMap | undefined = wrap) {
      if (!Number.isInteger(i) || i < 0 || i > increments) throw RangeError('spine frame')
      if (!i) return init.slice()
      const map = motion ? motion(i) : spine(inclination(i), band).map
      const out = new Float32Array(init.length)
      for (let j = 0; j < samples.length; j++)
        out.set(project(...transport(map, samples[j], thickness)), 3 * j)
      return out
    },
  }
}
