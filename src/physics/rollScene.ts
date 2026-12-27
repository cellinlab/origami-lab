import {
  Box3,
  Color,
  Float32BufferAttribute,
  BufferGeometry,
  Line,
  LineBasicMaterial,
  Points,
  PointsMaterial,
  Vector3,
} from 'three'
import { rig } from './rig.ts'
import { axes, rollBack, stripPoint } from './rollBack.ts'
import { rollMesh } from './rollMesh.ts'
import { firstArc, secondArc, land } from './rollProfile.ts'
import { returnMarks } from './returnMarks.ts'
import { kamiGauge } from './kami.ts'
import { axialSign } from './wrap.ts'

export function rollScene(host: HTMLElement) {
  const { mesh, controls, camera, center, recenter, fit, dispose, scene } = rig(host)
  const data = rollMesh()
  const pos = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
  const ink = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
  const colors = [0xd75431, 0xffbb6c, 0x12756f, 0x68b3a3, 0x374c6d, 0xffcd6e].map(
    (v) => new Color(v),
  )
  for (const [i, { x, y, z }] of data.rows.entries()) {
    const s = axes[y < 0 ? 1 : 0].v(x, y)
    const j = s < 0 ? 0 : s < firstArc ? 4 : s < secondArc ? 2 : s < land ? 5 : 2
    colors[j < 4 && z < 0 ? j + 1 : j].toArray(ink.array, 3 * i)
  }
  mesh.geometry.setIndex(data.faces)
  mesh.geometry.setAttribute('position', pos)
  mesh.geometry.setAttribute('color', ink)
  mesh.scale.x = axialSign
  const curve = new Line(
    new BufferGeometry(),
    new LineBasicMaterial({ color: 0xf9faf8, depthTest: false, transparent: true }),
  )
  const marker = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      size: 9,
      color: 0x33125f,
      depthTest: false,
      transparent: true,
      sizeAttenuation: false,
    }),
  )
  const neck = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      size: 7,
      color: 0xffffff,
      depthTest: false,
      transparent: true,
      sizeAttenuation: false,
    }),
  )
  neck.renderOrder = 4
  neck.frustumCulled = false
  scene.add(neck)
  curve.renderOrder = 2
  marker.renderOrder = 3
  curve.frustumCulled = marker.frustumCulled = false
  scene.add(curve, marker)
  const box = new Box3()
  let last = -1
  function aim(i: number, side: number) {
    const n = axes[side],
      s = side ? -1 : 1
    const v =
      i === 0
        ? new Vector3(-0.6, 0.4, 1)
        : i === 1
          ? new Vector3(-0.4, 1, 0.015)
          : new Vector3(-1, 0, 0)
    if (i === 2) {
      const at = rollBack(24)
      const p = stripPoint(side, 0)
      const a = at(p.x, p.y),
        b = at(p.x + n.ny, p.y - s * n.nx)
      v.set(axialSign * (b[0] - a[0]), b[1] - a[1], 0.015)
    }
    camera.zoom = i === 2 ? 1.55 : 1
    camera.updateProjectionMatrix()
    camera.position.copy(controls.target).addScaledVector(v.normalize(), 300)
    controls.update()
  }
  function update(step: number, side: number, s: number) {
    if (last !== step) {
      pos.array.set(data.frame(step))
      pos.needsUpdate = true
      box.setFromArray(pos.array)
      box.getCenter(center).multiply(mesh.scale)
      if (last < 0) aim(0, side)
      recenter()
      last = step
    }
    const at = rollBack(step)
    neck.geometry.setFromPoints(
      returnMarks.map(({ x, y }, i) => {
        const [a, b, c] = at(x, y, ((i ? 1 : -1) * kamiGauge) / 2)
        return new Vector3(axialSign * a, b, c)
      }),
    )
    const pt = (u: number) => {
      const p = stripPoint(side, u)
      const [a, b, c] = at(p.x, p.y)
      return new Vector3(a * axialSign, b, c)
    }
    curve.geometry.setFromPoints(Array.from({ length: 241 }, (_, i) => pt(-12 + (32 * i) / 240)))
    marker.geometry.setFromPoints([pt(s)])
    fit(box.getSize(new Vector3()).length() * 0.52)
  }
  return {
    update,
    aim,
    dispose() {
      for (const a of [curve, marker, neck]) {
        a.geometry.dispose()
        a.material.dispose()
      }
      dispose()
    },
  }
}
