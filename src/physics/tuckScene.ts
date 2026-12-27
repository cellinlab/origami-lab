import {
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  Points,
  PointsMaterial,
  Vector3,
} from 'three'
import { rig } from './rig.ts'
import { axialSign } from './wrap.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { reverseMesh, finish, tuckPose, inclination } from './tuckMesh.ts'
import { flow } from './tuckSlip.ts'
import { transverse, hinge, project } from './tuck.ts'
import { materialCoordinates, section, station } from './tuckProbe.ts'

export function tuckModel() {
  const source = sequenceMesh()
  const tuck = reverseMesh(source)
  const layers = section(tuck, materialCoordinates(tuck, source.first.frame(0)), ...station)
  return { ...source, tuck, layers }
}

export function tuckScene(host: HTMLDivElement, model: ReturnType<typeof tuckModel>) {
  const { mesh, scene, fit, recenter, camera, controls, center, dispose } = rig(host)
  mesh.scale.x = axialSign
  mesh.geometry.dispose()
  const box = new Box3()
  const neck = new Color(0x238c81),
    bill = new Color(0xe76833),
    bend = new Color(0xffbe58)
  function geometry(data: typeof model.first | typeof model.tuck) {
    const g = new BufferGeometry()
    g.setIndex(data.faces)
    const pos = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
    const ink = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
    for (let i = 0; i < data.count; i++) {
      // Fixed material labels. The same coarse vertices retain their
      // color across the handoff; no swap from the outer to inner packet.
      const u = transverse(model.tuck.rows[i])
      const color = Math.abs(u) < 0.44 ? bend : u > 0 ? bill : neck
      color.toArray(ink.array, 3 * i)
    }
    g.setAttribute('position', pos)
    g.setAttribute('color', ink)
    return { g, pos }
  }
  const coarse = geometry(model.first),
    fine = geometry(model.tuck)
  const target = new Vector3(axialSign * station[0], station[1], 0)
  const scale = new Line(
    new BufferGeometry().setFromPoints([-2, 2].map((z) => target.clone().setZ(z))),
    new LineBasicMaterial({ color: 0x42299d, depthTest: false, transparent: true }),
  )
  scale.renderOrder = 2
  scene.add(scale)
  const samples = new BufferGeometry()
  const track = new Float32BufferAttribute(new Float32Array(12), 3)
  samples.setAttribute('position', track)
  const dots = [
    new Points(
      samples,
      new PointsMaterial({ size: 9, color: 0x253443, depthTest: false, transparent: true }),
    ),
    new Points(
      samples,
      new PointsMaterial({ size: 5, color: 0xffffff, depthTest: false, transparent: true }),
    ),
  ]
  dots.forEach((p, j) => {
    p.frustumCulled = false
    p.renderOrder = 3 + j
    p.scale.x = axialSign
    scene.add(p)
  })
  let last = -1,
    focus = false
  function reset(close: boolean) {
    focus = close
    camera.zoom = 1
    const dir = focus ? new Vector3(1, 0.4, 0.08) : new Vector3(-0.32, 0.3, 1)
    camera.position.copy(controls.target).addScaledVector(dir.normalize(), 300)
    camera.updateProjectionMatrix()
    controls.update()
  }
  function update(k: number, close: boolean, slip: boolean, reorient = false) {
    if (focus !== close || last < 0 || reorient) reset(close)
    const { part, step } = tuckPose(k)
    if (last !== k) {
      const { pos, g } = part === 'tuck' ? fine : coarse
      mesh.geometry = g
      pos.array.set(model[part].frame(step))
      pos.needsUpdate = true
      box.setFromArray(pos.array)
      last = k
    }
    const mark = part === 'tuck' && !close
    dots.forEach((p) => (p.visible = mark))
    if (mark) {
      const bend = hinge(inclination(step))
      const { carrier } = flow(step)
      for (let i = 0; i < 4; i++) {
        const y = i % 2 ? 0.75 : -0.75,
          l = i < 2 ? 6 : -6
        track.setXYZ(i, ...project(...bend(slip ? carrier(y, l) : y, l, 0)))
      }
      track.needsUpdate = true
    }
    scale.visible = k === finish
    if (focus) center.copy(target)
    else box.getCenter(center).multiply(mesh.scale)
    recenter()
    fit(focus ? 3.8 : box.getSize(new Vector3()).length() * 0.51)
  }
  return {
    update,
    dispose() {
      samples.dispose()
      dots.forEach((p) => p.material.dispose())
      scale.geometry.dispose()
      scale.material.dispose()
      const unused = mesh.geometry === fine.g ? coarse : fine
      unused.g.dispose()
      dispose()
    },
  }
}
