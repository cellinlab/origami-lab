import {
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  Vector3,
} from 'three'
import { rig } from './rig.ts'
import { guideMesh } from './pleatMesh.ts'
import { finish, guide } from './guide.ts'
import { sectionExtent } from './pleat.ts'

export function guideScene(host: HTMLElement) {
  const { mesh, controls, camera, scene, fit, center, recenter, dispose } = rig(host)
  const data = guideMesh()
  const pos = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
  const ink = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
  const colors = [0x176765, 0x6ba89e, 0xda4e2f, 0xffbe72].map((v) => new Color(v))
  mesh.geometry.setIndex(data.faces)
  mesh.geometry.setAttribute('position', pos)
  mesh.geometry.setAttribute('color', ink)
  const line = (color: number, order: number) => {
    const a = new Line(
      new BufferGeometry(),
      new LineBasicMaterial({ color, transparent: true, depthTest: false }),
    )
    a.renderOrder = order
    a.frustumCulled = false
    scene.add(a)
    return a
  }
  const slice = line(0xffffff, 2),
    ray = line(0x743193, 3)
  // Look down -X with the same left/right and up/down as the section.
  for (const object of [mesh, slice, ray]) object.rotation.x = Math.PI / 2
  const box = new Box3()
  let last = -1
  function aim(i: number) {
    camera.zoom = i === 2 && last === finish ? 2.55 : 1
    camera.updateProjectionMatrix()
    camera.position.copy(controls.target).addScaledVector(
      new Vector3(
        ...[
          [0.32, 1, 1.4],
          [0, 0.001, 1],
          [-1, 0.01, 0.03],
        ][i],
      ).normalize(),
      300,
    )
    controls.update()
  }
  function update(k: number, x: number, h: number) {
    const g = guide(k)
    const fresh = last !== k
    if (fresh) {
      pos.array.set(data.frame(k))
      pos.needsUpdate = true
      for (const [i, { y, z }] of data.rows.entries()) {
        colors[(y > 0 ? 2 : 0) + (z < 0 ? 1 : 0)].toArray(ink.array, 3 * i)
      }
      ink.needsUpdate = true
      box.setFromArray(pos.array)
      box.getCenter(center).applyQuaternion(mesh.quaternion)
      if (last < 0 || (last === finish && k < finish && camera.zoom === 2.55)) aim(0)
      recenter()
      last = k
    }
    const e = sectionExtent(x)
    slice.geometry.setFromPoints(
      Array.from({ length: 1001 }, (_, j) => {
        const p = g.at(x, e * (j / 500 - 1))
        return new Vector3(p.x, p.v, p.u)
      }),
    )
    ray.visible = k === finish
    ray.geometry.setFromPoints([new Vector3(x, -8, -h), new Vector3(x, 8, -h)])
    fit(box.getSize(new Vector3()).length() * 0.53)
  }
  return {
    aim,
    update,
    dispose() {
      for (const obj of [slice, ray]) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
      dispose()
    },
  }
}
