import { gauge } from './prefold.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { subdivide } from './subdivide.ts'
import { broad, broadSteps, takeUp } from './loose.ts'

// Track the material of the original neck shell including its two cut
// ends. Limit the transverse span of edges where curvature develops.
export function looseMesh(source = sequenceMesh(), fine = true, thickness = gauge) {
  const { raw, first } = source
  if (!(thickness > 0 && Number.isFinite(thickness))) throw RangeError('paper thickness')
  // Other thicknesses stop before the first tightening motion. The
  // original handoff and narrow downstream packet belong to 71 µm.
  const trial = thickness !== gauge
  const rows = trial
    ? raw.map(({ x, y, z }) => ({ x, y, z: (Math.sign(z) * thickness) / 2 }))
    : raw.slice()
  const size = 0.18
  const { faces, parents } = subdivide(first.faces, raw.length, (i, j) => {
    if (!fine) return false
    const { x, y, z } = rows[i],
      { x: u, y: v, z: w } = rows[j]
    const g = Math.cos(Math.PI / 8),
      a = Math.sin(Math.PI / 8)
    const b1 = g * Math.abs(y) - a * x,
      b2 = g * Math.abs(v) - a * u
    const lo = Math.min(b1, b2),
      hi = Math.max(b1, b2),
      near = Math.abs(y) < Math.abs(v) ? y : v
    const turn =
      lo < (y >= 0 ? 6.7 : 8.8) &&
      hi > 0.28 &&
      hi - lo > size * Math.sqrt(Math.max(0.02, lo + 0.12))
    const middle = Math.abs(v - y) > size && near < 1.38 && near > -4.4
    if (!turn && !middle) return false
    rows.push({ x: (x + u) / 2, y: (y + v) / 2, z: (z + w) / 2 })
    return true
  })
  const steps = trial ? broadSteps : broadSteps + takeUp
  function frame(k: number) {
    if (!Number.isInteger(k) || k < 0 || k > steps) throw RangeError('wide fold')
    const out = new Float32Array(3 * rows.length)
    if (!trial && (!k || k === steps)) {
      out.set(first.frame(k ? broadSteps : 0))
      for (let j = raw.length; j < rows.length; j++) {
        const [a, b] = parents[j - raw.length]
        for (let d = 0; d < 3; d++) out[3 * j + d] = 0.5 * (out[3 * a + d] + out[3 * b + d])
      }
    } else {
      const { at } = broad(k)
      for (let i = 0; i < rows.length; i++) {
        const { x, y, z } = rows[i]
        out.set(at(x, y, z), 3 * i)
      }
    }
    return out
  }
  return { steps, count: rows.length, rows, parents, faces, frame }
}
