import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Vector3,
} from 'three'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { axialSign } from './wrap.ts'

// The cut is a separate rendering of the mapped material, not a new
// collision surface. Each column samples a line through the original
// thickness. After shear that line need no longer be straight.
export function fibreSection(layers = 1) {
  const group = new Group()
  group.scale.x = axialSign
  const n = 128,
    per = layers === 3 ? 5 : layers === 1 ? 17 : 3,
    m = layers * per - 1
  // Duplicate all contact surfaces. Never draw triangles or
  // material lines between independent sides of a sliding interface.
  const linked = (j: number) => j % per !== 0
  const fill = new BufferGeometry()
  const position = new Float32BufferAttribute(new Float32Array(3 * (n + 1) * (m + 1)), 3)
  const ink = new Float32BufferAttribute(new Float32Array(position.array.length), 3)
  const indices = []
  const inner = new Color(0x89c9bd),
    outer = new Color(0xf6d5a1)
  for (let j = 0; j <= m; j++) {
    const col = inner.clone().lerp(outer, layers > 1 ? Math.floor(j / per) / (layers - 1) : j / m)
    for (let i = 0; i <= n; i++) {
      const q = j * (n + 1) + i
      ink.setXYZ(q, col.r, col.g, col.b)
      if (i && linked(j)) indices.push(q - n - 2, q - n - 1, q, q, q - 1, q - n - 2)
    }
  }
  fill.setAttribute('position', position)
  fill.setAttribute('color', ink)
  fill.setIndex(indices)
  const band = new Mesh(fill, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }))
  band.frustumCulled = false
  const guides = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ color: 0x185d5d, transparent: true, opacity: 0.54, depthTest: false }),
  )
  guides.frustumCulled = false
  group.add(band, guides)
  const curves = [0, 1, 2].map((i) => {
    const line = new Line2(
      new LineGeometry(),
      new LineMaterial({ side: DoubleSide, transparent: true, depthTest: false, linewidth: 1.5 }),
    )
    line.frustumCulled = false
    line.renderOrder = 1 + i
    group.add(line)
    return line
  })
  group.visible = false
  function update(rows: Vector3[][], selected: Vector3[]) {
    const links: Vector3[] = []
    rows.forEach((points, j) => {
      points.forEach((p, i) => {
        p.toArray(position.array, 3 * (i + j * (n + 1)))
        if (i % 8 === 0 && linked(j)) links.push(rows[j - 1][i], p)
      })
    })
    position.needsUpdate = true
    guides.geometry.setFromPoints(links)
    for (const [i, line] of curves.entries()) {
      const pts = rows[(i * m) / 2]
      const active = selected === pts
      line.material.color.setHex(active ? 0xe74b20 : 0x205453)
      line.material.linewidth = active ? 3.4 : 1.5
      line.geometry.setPositions(pts.flatMap((p) => p.toArray()))
    }
  }
  return {
    group,
    update,
    dispose() {
      for (const item of [band, guides, ...curves]) {
        item.geometry.dispose()
        item.material.dispose()
      }
    },
  }
}
