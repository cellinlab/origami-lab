import { fibreSection } from './fibreSection.ts'
import {
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Line,
  LineSegments,
  LineBasicMaterial,
  Points,
  PointsMaterial,
  Vector3,
} from 'three'
import { sectionFrame, slice } from './warpLayers.ts'
import { rig } from './rig.ts'
import { axialSign } from './wrap.ts'
import { spinePlane } from './spineProbe.ts'
import type { WrapMap } from './spineMesh.ts'
import type { Lab } from './warpLayers.ts'

export function warpScene(host: HTMLElement, lab: Lab, layers = 1) {
  const { mesh, scene, camera, center, controls, fit, recenter, dispose } = rig(host)
  mesh.scale.x = axialSign
  mesh.geometry.dispose()
  const fine = lab.refined()
  const jade = new Color(0x218478),
    amber = new Color(0xffc65f),
    orange = new Color(0xe36438)
  function geometry(data: typeof fine | typeof lab.start) {
    const g = new BufferGeometry(),
      ink = new Float32Array(data.count * 3)
    for (let i = 0; i < data.count; i++) {
      const u = spinePlane.transverse(fine.rows[i])
      ;(Math.abs(u) < 0.44 ? amber : u > 0 ? orange : jade).toArray(ink, 3 * i)
    }
    g.setIndex(data.faces)
    const pos = new Float32BufferAttribute(new Float32Array(ink.length), 3)
    g.setAttribute('color', new Float32BufferAttribute(ink, 3))
    g.setAttribute('position', pos)
    return { g, pos }
  }
  const start = geometry(lab.start),
    end = geometry(fine)
  const contour = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ vertexColors: true }),
  )
  contour.scale.x = axialSign
  contour.frustumCulled = false
  scene.add(contour)
  let lastSlice = -1
  const samples = new Float32BufferAttribute(new Float32Array(6), 3)
  const trace = new Float32BufferAttribute(new Float32Array(6), 3)
  const points = new BufferGeometry().setAttribute('position', samples)
  const ray = new Line(
    new BufferGeometry().setAttribute('position', trace),
    new LineBasicMaterial({ color: 0x6339be, transparent: true, depthTest: false }),
  )
  const curve = new Line(
    new BufferGeometry(),
    new LineBasicMaterial({ color: 0xf34517, depthTest: false, transparent: true }),
  )
  const section = fibreSection(layers)
  scene.add(section.group)
  const dot = new Points(
    points,
    new PointsMaterial({ size: 10, color: 0x172c31, transparent: true, depthTest: false }),
  )
  const core = new Points(
    points,
    new PointsMaterial({ size: 5, color: 0xffffff, transparent: true, depthTest: false }),
  )
  const hit = new Float32BufferAttribute(new Float32Array(3), 3)
  const hot = new Points(
    new BufferGeometry().setAttribute('position', hit),
    new PointsMaterial({ size: 10, color: 0xe51a51, transparent: true, depthTest: false }),
  )
  ;[ray, curve, dot, core, hot].forEach((v, i) => {
    v.renderOrder = i + 4
    v.frustumCulled = false
    v.scale.x = axialSign
    scene.add(v)
  })
  let frame = -1,
    view = -1,
    radius = 0
  const middle = new Vector3()
  function aim(id: number) {
    view = id
    camera.zoom = 1
    const dir = [
      new Vector3(-0.48, 0.35, 1),
      new Vector3(0.19, 0.465, 1),
      new Vector3(1.38, -1, 0.06),
      new Vector3(-0.0001, 1, 0),
      new Vector3(0.19, 0.465, 1),
      new Vector3(1.1, 0.55, 0.76),
      new Vector3(0.81, -0.587, 0),
    ][id]
    camera.position.copy(controls.target).addScaledVector(dir.normalize(), 300)
    camera.updateProjectionMatrix()
    controls.update()
  }
  let lastTurn: WrapMap | undefined
  function update(
    k: number,
    marks: Vector3[],
    mode: number,
    line?: { a: number; b: number; pre: number },
    peak?: Vector3,
    path?: Vector3[],
    ruler = false,
    turn?: WrapMap,
    skins?: Vector3[][],
  ) {
    const detail = mode === 5 && skins && path
    const id = detail ? 6 : mode
    if (view !== id) aim(id)
    if (frame !== k || turn !== lastTurn) {
      const { positions } = lab.frame(k, turn)
      lastTurn = turn
      lastSlice = -1
      const { g, pos } = k < lab.opened ? start : end
      pos.array.set(positions)
      pos.needsUpdate = true
      mesh.geometry = g
      const box = new Box3().setFromBufferAttribute(pos)
      box.getCenter(middle).multiply(mesh.scale)
      radius = box.getSize(new Vector3()).length() * 0.54
      frame = k
    }
    marks.forEach((p, i) => p.toArray(samples.array, i * 3))
    samples.needsUpdate = true
    const cut = mode === 3 && !!line
    const plane = sectionFrame(line?.pre ?? 0)
    const global = cut ? sectionFrame(0).global : plane.global
    const measuring = mode === 5 || ruler
    ray.visible = !!line || measuring
    section.group.visible = !!detail
    if (detail) section.update(skins, path)
    curve.visible = measuring && !!path && !detail
    if (measuring) {
      if (path) curve.geometry.setFromPoints(path)
      marks.forEach((p, i) => p.toArray(trace.array, i * 3))
      trace.needsUpdate = true
    } else if (line) {
      const reach = k === lab.finish ? 4.5 : 1.5
      trace.setXYZ(0, ...global(line.a, line.b, -reach))
      trace.setXYZ(1, ...global(line.a, line.b, reach))
      trace.needsUpdate = true
    }
    mesh.visible = !cut && !detail
    dot.visible = core.visible = !cut && !(layers > 3 && mode === 4 && peak)
    hot.visible = !!peak && !cut && mode !== 5
    if (peak) {
      peak.toArray(hit.array)
      hit.needsUpdate = true
    }
    contour.visible = cut
    if (cut && lastSlice !== k) {
      const { points, owners } = slice(
        plane.local((k < lab.opened ? start : end).pos.array),
        k < lab.opened ? lab.start.faces : fine.faces,
        line.b,
      )
      const colors = new Float32Array(points.length)
      owners.forEach((id, i) =>
        (spinePlane.transverse(fine.rows[id]) > 0 ? orange : jade).toArray(colors, i * 3),
      )
      contour.geometry.dispose()
      contour.geometry = new BufferGeometry()
      contour.geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
      contour.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
      lastSlice = k
    }
    if (detail) new Box3().setFromPoints(skins.flat()).getCenter(center).multiply(mesh.scale)
    else if (mode === 4 && peak) center.copy(peak).multiply(mesh.scale)
    else if (mode === 5) center.lerpVectors(marks[0], marks[1], 0.5).multiply(mesh.scale)
    else if (mode === 1 || cut) {
      if (line) center.set(...global(line.a, line.b, 0))
      else center.lerpVectors(marks[0], marks[1], 0.5)
      center.multiply(mesh.scale)
    } else center.copy(middle)
    recenter()
    fit(
      mode === 5
        ? skins
          ? 0.13
          : Math.max(ruler ? 1.06 : 1.9, marks[0].distanceTo(marks[1]) * 0.86)
        : mode === 4 && peak
          ? 1.8
          : cut
            ? k === lab.finish
              ? 4.15
              : 1.12
            : mode === 1
              ? line
                ? k === lab.finish
                  ? 7.2
                  : 2.2
                : Math.max(3.2, marks[0].distanceTo(marks[1]) * 0.7)
              : radius,
    )
  }
  return {
    update,
    aim,
    dispose() {
      dispose()
      start.g.dispose()
      end.g.dispose()
      contour.geometry.dispose()
      contour.material.dispose()
      section.dispose()
      hot.geometry.dispose()
      hot.material.dispose()
      curve.geometry.dispose()
      curve.material.dispose()
      ray.geometry.dispose()
      points.dispose()
      ray.material.dispose()
      dot.material.dispose()
      core.material.dispose()
    },
  }
}
