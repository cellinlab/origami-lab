import { sequenceMesh } from './sequenceMesh.ts'
import { subdivide } from './subdivide.ts'
import { kamiGauge } from './kami.ts'
import { rollBack, axes, firstArc, secondArc, land, backStop } from './rollBack.ts'

export function rollMesh(size = 0.21) {
  const { raw, first } = sequenceMesh()
  const rows = raw.map(({ x, y, z }) => ({ x, y, z: (Math.sign(z) * kamiGauge) / 2 }))
  const { faces, parents } = subdivide(first.faces, rows.length, (i, j) => {
    const { x, y, z } = rows[i],
      { x: a, y: b, z: d } = rows[j]
    const axis = axes[y + b < 0 ? 1 : 0]
    const v = axis.v(x, y),
      u = axis.v(a, b)
    const lo = Math.min(v, u),
      hi = Math.max(v, u)
    const curve = ((lo < firstArc && hi > 0) || (lo < land && hi > secondArc)) && hi - lo > size
    const center = Math.min(y, b) < 1.38 && Math.max(y, b) > -4.4 && Math.abs(y - b) > size
    if (!curve && !center) return false
    rows.push({ x: (x + a) / 2, y: (y + b) / 2, z: (z + d) / 2 })
    return true
  })
  function frame(i: number) {
    const at = rollBack(i),
      out = new Float32Array(3 * rows.length)
    rows.forEach(({ x, y, z }, j) => out.set(at(x, y, z), j * 3))
    return out
  }
  return { rows, faces, parents, count: rows.length, steps: backStop, frame }
}
