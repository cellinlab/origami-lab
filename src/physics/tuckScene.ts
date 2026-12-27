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

import { spineMesh } from './spineMesh.ts'
import { looseMesh } from './looseMesh.ts'
import { broadIndex, returnReading, layerWindows } from './loose.ts'
import { billSlope } from '../models/crane/pattern.ts'
import { spinePlane, spineStation, traceReturn, readMarks } from './spineProbe.ts'
import { gauge } from './prefold.ts'
export function tuckModel(moving = false, wide = false, thickness = gauge) {
  if (thickness !== gauge && (!moving || wide))
    throw Error('thickness override only covers the final tuck')
  const source = sequenceMesh()
  const tuck = moving ? spineMesh(source, true, undefined, thickness) : reverseMesh(source)
  const at = moving ? spineStation : station
  const layers = section(
    tuck,
    materialCoordinates(tuck, source.first.frame(0)),
    at[0],
    at[1],
    undefined,
    moving ? spinePlane : undefined,
  )
  return {
    loose: wide ? looseMesh(source) : null,
    first: source.first,
    second: source.second,
    tuck,
    layers,
    at,
    moving,
    thickness,
  }
}

export function tuckScene(host: HTMLDivElement, model: ReturnType<typeof tuckModel>) {
  const { mesh, scene, fit, recenter, camera, controls, center, dispose } = rig(host)
  mesh.scale.x = axialSign
  mesh.geometry.dispose()
  const { moving, at } = model
  const box = new Box3()
  const neck = new Color(0x238c81),
    bill = new Color(0xe76833),
    bend = new Color(0xffbe58)
  function geometry(
    data: typeof model.first | typeof model.tuck | NonNullable<typeof model.loose>,
  ) {
    const g = new BufferGeometry()
    g.setIndex(data.faces)
    const pos = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
    const ink = new Float32BufferAttribute(new Float32Array(3 * data.count), 3)
    for (let i = 0; i < data.count; i++) {
      // Subdivision parents in the wide part have their own indices.
      if (model.loose && data === model.loose && i >= model.first.count) {
        const [a, b] = model.loose.parents[i - model.first.count]
        for (let j = 0; j < 3; j++)
          ink.array[3 * i + j] = (ink.array[3 * a + j] + ink.array[3 * b + j]) / 2
        continue
      }
      // Fixed material labels. The same coarse vertices retain their
      // color across the handoff; no swap from the outer to inner packet.
      const u = (moving ? spinePlane.transverse : transverse)(model.tuck.rows[i])
      const color = Math.abs(u) < 0.44 ? bend : u > 0 ? bill : neck
      color.toArray(ink.array, 3 * i)
    }
    g.setAttribute('position', pos)
    g.setAttribute('color', ink)
    return { g, pos }
  }
  const coarse = geometry(model.first),
    fine = geometry(model.tuck),
    wideShell = model.loose ? geometry(model.loose) : null
  const segment = new Float32BufferAttribute(new Float32Array(6), 3)
  const distance = new Line(
    new BufferGeometry().setAttribute('position', segment),
    new LineBasicMaterial({ color: 0x42299d, transparent: true, depthTest: false }),
  )
  distance.renderOrder = 2
  distance.frustumCulled = false
  distance.scale.x = axialSign
  scene.add(distance)
  const outlines = Array.from({ length: model.loose ? 4 : 0 }, (_, i) => {
    const pos = new Float32BufferAttribute(new Float32Array(15), 3)
    const line = new Line(
      new BufferGeometry().setAttribute('position', pos),
      new LineBasicMaterial({ color: 0xffce40, depthTest: false, transparent: true }),
    )
    line.renderOrder = 3 + i
    line.frustumCulled = false
    line.scale.x = axialSign
    scene.add(line)
    return { line, pos }
  })
  const target = new Vector3(axialSign * at[0], at[1], 0)
  const scale = new Line(
    new BufferGeometry().setFromPoints(
      (moving ? [-4.5, 4.5] : [-2, 2]).map((z) => target.clone().setZ(z)),
    ),
    new LineBasicMaterial({ color: 0x42299d, depthTest: false, transparent: true }),
  )
  scale.renderOrder = 2
  scene.add(scale)
  const samples = new BufferGeometry()
  const track = new Float32BufferAttribute(new Float32Array(moving ? 6 : 12), 3)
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
    focus = false,
    sideOn = false,
    previousWide = -1
  function reset(close: boolean, side: boolean) {
    sideOn = side
    focus = close
    camera.zoom = 1
    const dir = side
      ? new Vector3(billSlope, -1, 0.1)
      : focus
        ? new Vector3(1, 0.4, 0.08)
        : new Vector3(-0.32, 0.3, 1)
    camera.position.copy(controls.target).addScaledVector(dir.normalize(), 300)
    camera.updateProjectionMatrix()
    controls.update()
  }
  function update(
    k: number,
    close: boolean,
    slip: boolean,
    reorient = false,
    wideFrame = -1,
    compact = false,
    side = false,
  ) {
    if (focus !== close || last < 0 || reorient || side !== sideOn) reset(close, side)
    const { part, step } = tuckPose(k)
    if (model.thickness !== gauge && (part !== 'tuck' || wideFrame >= 0))
      throw RangeError('unsupported handoff')
    const rolling = wideFrame >= 0 && !compact ? wideFrame : -1
    const measure = wideFrame >= 0 ? returnReading(wideFrame, compact) : null
    const planes = rolling < 0 ? null : layerWindows(rolling)
    outlines.forEach(({ line, pos }, i) => {
      const corners = planes?.windows[i]
      line.visible = !!corners
      if (corners) {
        corners.forEach((p, j) => pos.setXYZ(j, ...p))
        pos.needsUpdate = true
      }
    })
    distance.visible = !!measure?.folded
    if (measure?.folded) {
      segment.setXYZ(0, ...measure.edge)
      segment.setXYZ(1, ...measure.foot)
      segment.needsUpdate = true
    }
    if (last !== k || previousWide !== rolling) {
      const { pos, g } = rolling >= 0 ? wideShell! : part === 'tuck' ? fine : coarse
      mesh.geometry = g
      pos.array.set(
        rolling >= 0 ? model.loose!.frame(broadIndex(rolling)) : model[part].frame(step),
      )
      pos.needsUpdate = true
      box.setFromArray(pos.array)
      last = k
      previousWide = rolling
    }
    const trace = measure
      ? readMarks(measure.at)
      : moving && !close
        ? traceReturn(k, model.thickness)
        : null
    const mark = moving ? trace !== null : part === 'tuck' && !close
    dots.forEach((p) => (p.visible = mark))
    if (trace) {
      trace.points.forEach(({ x, y, z }, i) => track.setXYZ(i, x, y, z))
      track.needsUpdate = true
    } else if (mark) {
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
    fit(focus ? (moving ? 5.7 : 3.8) : box.getSize(new Vector3()).length() * 0.51)
  }
  return {
    update,
    dispose() {
      samples.dispose()
      dots.forEach((p) => p.material.dispose())
      scale.geometry.dispose()
      scale.material.dispose()
      outlines.forEach(({ line }) => {
        line.geometry.dispose()
        line.material.dispose()
      })
      distance.geometry.dispose()
      distance.material.dispose()
      for (const data of [wideShell, coarse, fine])
        if (data && mesh.geometry !== data.g) data.g.dispose()
      dispose()
    },
  }
}
