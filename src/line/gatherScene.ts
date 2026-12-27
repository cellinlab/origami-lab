import * as T from 'three'
import { gatherRig, travel as f, gatherAt, type GatherSpline, type Gather } from './gather.ts'
import { fixture } from './handoff.ts'
import { d } from './cycle.ts'
import { vertices, indices } from './skins.ts'
import type { Part } from './machine.ts'

// The rigid tubes end 7 mm short of the sheet. Draw the compliant span
// explicitly between its two rims. Neither suction nor seal is inferred.
export function gatherScene(scene: T.Scene, create: (p: Part) => T.Mesh, spline: GatherSpline) {
  const idle = gatherAt(0, spline),
    parts = gatherRig(idle).map(create)
  const paper = new T.BufferGeometry(),
    faces = indices()
  paper.setIndex(faces.all)
  const xyz = new T.BufferAttribute(new Float32Array(vertices(idle.chart.net).length), 3)
  paper.setAttribute('position', xyz)
  const col = new Float32Array(xyz.array.length)
  for (let j = 0; j < 2; j++) {
    const c = new T.Color(j === 0 ? 0xffdda1 : 0xe49a4f)
    for (let k = (j * col.length) / 2; k < ((j + 1) * col.length) / 2; k += 3) c.toArray(col, k)
  }
  paper.setAttribute('color', new T.BufferAttribute(col, 3))
  const sheet = new T.Mesh(
    paper,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.85 }),
  )
  sheet.frustumCulled = false
  sheet.castShadow = sheet.receiveShadow = true
  scene.add(sheet)
  const count = 48
  const cups = Array.from({ length: 5 }, () => {
    const g = new T.BufferGeometry(),
      p = new T.BufferAttribute(new Float32Array(6 * count), 3)
    g.setAttribute('position', p)
    const ix = []
    for (let i = 0; i < count; i++) {
      const k = 2 * i,
        l = (k + 2) % (2 * count)
      ix.push(k, k + 1, l, l, k + 1, l + 1)
    }
    g.setIndex(ix)
    const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ side: T.DoubleSide }))
    mesh.frustumCulled = false
    scene.add(mesh)
    return { p, mesh }
  })
  let last = -1
  const axis = new T.Vector3(1, 0, 0)
  function update(active: Gather | null, show: boolean, fault: boolean, forming = false) {
    const q = active ?? idle
    const layout = gatherRig(q)
    parts.forEach((o, i) => {
      o.position.fromArray(layout[i].center)
      o.rotation.x = layout[i].roll
    })
    cups.forEach(({ p, mesh }, i) => {
      if (i === 4) {
        mesh.visible = !forming
        const seat = q.receiver
        const reach = q.t <= 27 ? Math.min(1, Math.max(0, q.t - 21)) : 0
        const v = (0.5 - fixture.uv / fixture.samples) * 150 * Math.SQRT2
        for (let j = 0; j < count; j++) {
          const angle = (2 * Math.PI * j) / count,
            dx = 4 * Math.cos(angle),
            dy = 4 * Math.sin(angle)
          const tip = new T.Vector3(dx, seat.y - dy, d.deck + f.lowerSeat + 6.5)
          if (reach) tip.lerp(q.point(dx, v + dy), reach)
          p.setXYZ(2 * j, dx, seat.y - dy, d.deck + f.lowerSeat)
          p.setXYZ(2 * j + 1, tip.x, tip.y, tip.z)
        }
        mesh.material.color.set(seat.hold ? (fault && q.t === 22 ? 0xbf4024 : 0x009571) : 0x203739)
        p.needsUpdate = true
        mesh.geometry.computeVertexNormals()
        return
      }
      const arm = i < 2 ? q.front : q.rear
      const origin = new T.Vector3(arm.x, arm.y, arm.z)
      mesh.material.color.set(arm.hold ? 0x009571 : 0x203739)
      const conform = q.t >= 4 && q.t <= (i < 2 ? 22 : 12)
      for (let j = 0; j < count; j++) {
        const u = (2 * Math.PI * j) / count,
          x = i % 2 ? f.x : -f.x
        for (let r = 0; r <= 1; r++) {
          const radius = r ? f.r : 2,
            dx = radius * Math.cos(u),
            dy = radius * Math.sin(u)
          const v =
            r && conform
              ? q.point(x + dx, arm.s * f.y + dy)
              : new T.Vector3(x + dx, dy, -f.reach + (r ? 0 : f.boot))
                  .applyAxisAngle(axis, arm.angle)
                  .add(origin)
          p.setXYZ(j * 2 + r, v.x, v.y, v.z)
        }
      }
      p.needsUpdate = true
      mesh.geometry.computeVertexNormals()
    })
    sheet.visible = !!active && show && q.t <= 27
    if (!sheet.visible) return
    sheet.position.set(q.x, 0, q.z)
    sheet.rotation.x = q.rx
    if (last !== q.k) {
      last = q.k
      xyz.array.set(vertices(q.chart.net))
      xyz.needsUpdate = true
      paper.computeVertexNormals()
    }
  }
  return {
    update,
    dispose() {
      parts.forEach((o) => o.geometry.dispose())
      for (const mesh of [sheet, ...cups.map((c) => c.mesh)]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
