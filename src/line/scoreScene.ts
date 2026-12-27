import * as T from 'three'
import { guides, section, stylus as tool } from './score.ts'
import { d, type Stop } from './cycle.ts'

// A moving patch resolves both normal-offset skins near the contact. Outside
// the patch the sheet is flat, so a single band on each side suffices.
function skin(size: number, offset: number, color: number, rotation: number) {
  const n = 42
  const geo = new T.PlaneGeometry(size, size, n, n)
  const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color, side: T.DoubleSide }))
  mesh.rotation.z = rotation
  mesh.receiveShadow = true
  const pos = geo.attributes.position
  const c = Math.cos(rotation),
    s = Math.sin(rotation)
  function axis(p: number) {
    const r = size / 2,
      a = tool.footprint
    const center = T.MathUtils.clamp(p, -r + a + 0.01, r - a - 0.01)
    return Array.from({ length: n + 1 }, (_, i) =>
      i === 0 ? -r : i === n ? r : center + a * ((2 * (i - 1)) / (n - 2) - 1),
    )
  }
  function update(x: number, y: number, depth: number) {
    const u = c * x + s * y,
      v = c * y - s * x,
      xx = axis(u),
      yy = axis(v)
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const dx = xx[i] - u,
          dy = yy[n - j] - v,
          r = Math.hypot(dx, dy)
        const p = section(r, offset, depth),
          k = r === 0 ? 1 : p.r / r
        pos.setXYZ(j * (n + 1) + i, u + dx * k, v + dy * k, p.z)
      }
    pos.needsUpdate = true
    geo.computeVertexNormals()
  }
  return { mesh, update }
}

export function scoreScene(scene: T.Scene) {
  const plane = new T.Group()
  plane.position.set(-d.pitch, 0, d.deck)
  scene.add(plane)
  const top = skin(150, tool.gauge / 2, 0xffe6ba, Math.PI / 4)
  const back = skin(150, -tool.gauge / 2, 0xe1b17d, Math.PI / 4)
  const pad = skin(d.tray, -tool.gauge / 2, 0x3a4c54, 0)
  const sides = new T.Mesh(new T.BoxGeometry(d.tray, d.tray, tool.pad), pad.mesh.material)
  sides.geometry.setDrawRange(0, 24)
  sides.position.z = -tool.pad / 2
  plane.add(sides)
  const edge = new T.Mesh(
    new T.BoxGeometry(150, 150, tool.gauge),
    new T.MeshStandardMaterial({ color: 0xe1b17d }),
  )
  edge.geometry.setDrawRange(0, 24) // side walls only
  edge.position.z = tool.gauge / 2
  edge.rotation.z = Math.PI / 4
  plane.add(top.mesh, back.mesh, pad.mesh, edge)
  const ink = new T.PlaneGeometry(1, 1).translate(0.5, 0, 0)
  const colors = [0xc09969, 0x137f76, 0xf04f16].map((color) => new T.MeshBasicMaterial({ color }))
  const strokes = guides.map(({ start, end, length }) => {
    const mark = new T.Mesh(ink, colors[0])
    mark.position.set(start.x, start.y, tool.gauge + 0.012)
    mark.rotation.z = Math.atan2(end.y - start.y, end.x - start.x)
    mark.scale.set(length, 0.62, 1)
    plane.add(mark)
    return mark
  })
  const trail = new T.Mesh(ink, colors[2])
  plane.add(trail)
  function update(q: Stop, visible: boolean, close: boolean) {
    plane.visible = visible
    if (!visible) return
    const depth = Math.max(0, tool.gauge - q.z)
    for (const layer of [pad, back, top]) layer.update(q.x, q.y, depth)
    const index = q.score?.index ?? -1
    strokes.forEach((line, i) => {
      line.material = colors[i < index ? 1 : 0]
      line.scale.y = (i === index ? 1.45 : 0.65) * (close ? 0.22 : 1)
    })
    trail.visible = !!q.score && ['draw', 'release', 'lift'].includes(q.score.phase)
    if (trail.visible) {
      const { start } = guides[index]
      trail.position.copy(strokes[index].position)
      trail.position.z += 0.01
      trail.rotation.copy(strokes[index].rotation)
      trail.scale.set(Math.hypot(q.x - start.x, q.y - start.y), close ? 0.36 : 1.55, 1)
    }
  }
  return {
    update,
    dispose() {
      for (const m of [top.mesh, back.mesh, pad.mesh, edge]) {
        m.geometry.dispose()
        m.material.dispose()
      }
      sides.geometry.dispose()
      ink.dispose()
      colors.forEach((m) => m.dispose())
    },
  }
}
