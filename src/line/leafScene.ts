import * as T from 'three'
import { sheetAt } from '../physics/prefold.ts'
import { leafAt, materialPoint, tutorial, rig, foldStation as f } from './leaf.ts'
import type { Part } from './machine.ts'

// The connectivity only changes on a flat handoff. Outer edges and both
// skins share the material sampling used by the pre-fold inspector.
export function foldingBay(scene: T.Scene, create: (p: Part) => T.Mesh) {
  const idle = leafAt(0),
    parts = rig(idle).map(create)
  const paper = new T.Group()
  scene.add(paper)
  const front = new T.MeshStandardMaterial({ color: 0xffdda1, roughness: 0.8 })
  const back = new T.MeshStandardMaterial({ color: 0xe49a4f, roughness: 0.8 })
  const rim = new T.MeshStandardMaterial({ color: 0xb36d33, side: T.DoubleSide })
  const geo = new T.BufferGeometry()
  const sheet = new T.Mesh(geo, [front, back, rim])
  sheet.frustumCulled = false
  sheet.castShadow = sheet.receiveShadow = true
  paper.add(sheet)
  let prev = -1
  let grid = sheetAt(tutorial(idle), 64)
  const dotColors = [0xbe4522, 0x167767, 0x504695, 0xb07e26]
  const marks = dotColors.map((color, i) => {
    const disc = new T.Mesh(
      new T.CircleGeometry(2.25, 24),
      new T.MeshBasicMaterial({ color, side: T.DoubleSide }),
    )
    paper.add(disc)
    const a = (Math.PI * i) / 2
    return { disc, p: new T.Vector3(97 * Math.cos(a), 97 * Math.sin(a), f.gauge / 2 + 0.015) }
  })
  function update(
    time: number | undefined,
    show: boolean,
    incoming?: import('./leaf.ts').LeafPose,
  ) {
    const q = incoming ?? (time === undefined ? idle : leafAt(time))
    const current = rig(q)
    parts.forEach((part, i) => {
      const { center, roll, spin } = current[i]
      part.position.fromArray(center)
      part.rotation.set(roll, 0, spin)
    })
    paper.visible = show && time !== undefined
    if (!paper.visible) return
    if (prev !== q.fold) {
      prev = q.fold
      grid = sheetAt(tutorial(q), 64)
      const n = grid.u.length
      const index = grid.faces.flat()
      const edges = new Map<string, number[]>()
      for (const tri of grid.faces)
        tri.forEach((a, j) => {
          const b = tri[(j + 1) % 3],
            key = [Math.min(a, b), Math.max(a, b)].join()
          if (edges.has(key)) edges.delete(key)
          else edges.set(key, [a, b])
        })
      const border = Array.from(edges.values()).flatMap(([a, b]) => [a, a + n, b + n, a, b + n, b])
      geo.dispose()
      geo.clearGroups()
      geo.setIndex([
        ...index,
        ...index
          .slice()
          .reverse()
          .map((i) => i + n),
        ...border,
      ])
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array(6 * n), 3))
      geo.deleteAttribute('normal')
      geo.addGroup(0, index.length, 0)
      geo.addGroup(index.length, index.length, 1)
      geo.addGroup(2 * index.length, border.length, 2)
    }
    const pos = geo.attributes.position
    grid.u.forEach((u, j) => {
      for (const side of [0, 1]) {
        const p = materialPoint(q, u.clone().setZ((0.5 - side) * f.gauge))
        pos.setXYZ(j + side * grid.u.length, p.x, p.y, p.z)
      }
    })
    pos.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    for (const { disc, p } of marks) {
      disc.position.copy(materialPoint(q, p))
      const normal = materialPoint(q, p.clone().setZ(1)).sub(disc.position).normalize()
      disc.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), normal)
    }
  }
  function dispose() {
    for (const p of parts) p.geometry.dispose()
    for (const m of [front, back, rim]) m.dispose()
    geo.dispose()
    for (const { disc } of marks) {
      disc.geometry.dispose()
      disc.material.dispose()
    }
  }
  return { update, dispose }
}
