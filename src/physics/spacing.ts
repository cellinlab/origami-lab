import { Vector3 } from 'three'
import type { Sheet } from './body.ts'
import { gauge } from './prefold.ts'
import { skinPair, type SquareState } from './square.ts'
import report from './square.json' with { type: 'json' }

export const scaleMax = Math.ceil(Math.max(...report.spans.map((r) => r.drift)))

// Resample two local windows in material space. The centre vertex
// of each patch is exactly the point used for the measured gap.
export function microscope(
  state: SquareState,
  { uv, sides }: Pick<typeof report.spacing, 'uv' | 'sides'> = report.spacing,
) {
  const s: Sheet = { count: 0, u: [], seed: [], x: [], d: [], faces: [] }
  const n = 24,
    width = 0.64
  for (const [u, v] of uv) {
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const a = u + (i / n - 0.5) * width,
          b = v + (j / n - 0.5) * width
        const p = new Vector3((a - b) / Math.SQRT2, (a + b - 150) / Math.SQRT2, 0)
        const { center, normal } = state.frame(p)
        const k = s.count++
        s.u.push(p)
        s.x.push(center)
        s.d.push(normal.multiplyScalar(gauge / 2))
        if (i && j) s.faces.push([k - n - 2, k - n - 1, k], [k - n - 2, k, k - 1])
      }
  }
  s.seed = s.u
  const { left, right } = skinPair(state, uv, sides)
  const up = right.clone().sub(left).normalize()
  const origin = left.clone().lerp(right, 0.5)
  // Sight along the tangent plane, perpendicular to the ruler. An
  // oblique ruler can otherwise be hidden behind the near paper skin.
  const { normal, du } = state.frame(s.u[((n + 1) ** 2) >> 1])
  const view = normal.clone().cross(up)
  if (view.lengthSq() < 1e-10) view.copy(du).projectOnPlane(up)
  view.normalize()
  return { sheet: s, origin, up, view, left, right }
}
