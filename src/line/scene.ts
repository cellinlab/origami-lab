import { storage, deposit } from './batch.ts'
import { braceAt, cage } from './brace.ts'
import { slide, outputAt, outputRig } from './output.ts'
import { headYaw, drawRig, drawCenter, drawEnd, sideHeads, sideSwitch, sideEnd } from './draw.ts'
import { feederScene } from './feederScene.ts'
import type { Pick } from './feeder.ts'
import { nipRig, nipAt, rollAt } from './nip.ts'
import { liftAt, heldAt, formAt, landedAt, withdrawAt } from './preform.ts'
import { formScene } from './preformScene.ts'
import type { FormSheet } from './preformSheet.ts'
import { gatherScene } from './gatherScene.ts'
import { gatherAt, type GatherSpline } from './gather.ts'
import { turnParts, rotating, world } from './turnover.ts'
import type { reversePlan } from './reverse.ts'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { foldingBay } from './leafScene.ts'
import { leafAt, foldStation } from './leaf.ts'
import { scoreScene } from './scoreScene.ts'
import { makePaper } from '../paper.ts'
import { crane } from '../models/crane/index.ts'
import { machine, type Part } from './machine.ts'
import { d, head, paperHeight, type Stop } from './cycle.ts'

import { cell, dock, type Program } from './handoff.ts'
import { displaySheet } from './skins.ts'
import type { Kami } from '../physics/kami.ts'

const colors: Record<string, number> = {
  ivory: 0xe7e6de,
  slate: 0x3a4c54,
  charcoal: 0x29353b,
  teal: 0x157b76,
  orange: 0xff7027,
  light: 0xf2f0e9,
  dark: 0x192328,
  steel: 0x9babb6,
}
export type View =
  | 'feed'
  | 'output'
  | 'all'
  | 'work'
  | 'top'
  | 'shoe'
  | 'section'
  | 'dock'
  | 'corner'
  | 'press'
  | 'nib'
  | 'leaf'
  | 'gather'
  | 'form'
  | 'profile'
  | 'brace'
  | 'nip'
  | 'draw'
  | 'seal'
  | 'edge'
  | 'take'

export function drawLine(
  el: HTMLCanvasElement,
  initial: Stop,
  trial?: { sheet: Kami; plan: Program; turn?: ReturnType<typeof reversePlan> },
  gather?: GatherSpline,
  formSheet?: FormSheet,
  magazine?: Pick,
  withBrace = false,
  batch = false,
) {
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 4500)
  cam.up.set(0, 0, 1)
  const renderer = new T.WebGLRenderer({ canvas: el, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const orbit = new OrbitControls(cam, el)
  orbit.maxZoom = 12
  orbit.minZoom = 0.35
  const sun = new T.DirectionalLight(0xfff9ee, 2.6)
  sun.position.set(-380, -530, 830)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, {
    left: -600,
    right: 600,
    top: 600,
    bottom: -600,
    near: 50,
    far: 2100,
  })
  sun.shadow.normalBias = 0.35
  const rim = new T.DirectionalLight(0xe8f7ff, 1.4)
  rim.position.set(400, 240, 320)
  const sky = new T.HemisphereLight(0xf6fbff, 0xffeddc, 1.65)
  sky.position.set(0, 0, 1)
  scene.add(sun, rim, sky)
  const materials = new Map<string, T.MeshStandardMaterial>()
  const floor = new T.Mesh(new T.PlaneGeometry(2600, 1700), new T.ShadowMaterial({ opacity: 0.12 }))
  floor.receiveShadow = true
  floor.position.z = -10.1
  scene.add(floor)
  const hardware = new T.Group()
  scene.add(hardware)
  function node(p: Part) {
    const [w, l, h] = p.size
    let geo: T.BufferGeometry
    if (p.id.startsWith('nip-roller')) {
      // Revolve a cropped sphere around the pin. Colour a radial index
      // on the side faces so passive rotation is visible in profile.
      const cap = Math.asin(w / l)
      const curve = Array.from({ length: 33 }, (_, i) => {
        const a = cap * (i / 16 - 1)
        return new T.Vector2(l * 0.5 * Math.cos(a), l * 0.5 * Math.sin(a))
      })
      const edges = [
        new T.Vector2(0.405, -w / 2),
        ...curve,
        new T.Vector2(0.405, w / 2),
        new T.Vector2(0.405, -w / 2),
      ]
      geo = new T.LatheGeometry(edges, 96).rotateZ(Math.PI / 2)
      const color = new T.Color(),
        v = geo.getAttribute('position')
      const buffer = new T.BufferAttribute(new Float32Array(3 * v.count), 3)
      for (let i = 0; i < v.count; i++) {
        const angle = Math.atan2(v.getY(i), v.getZ(i))
        color.set(Math.abs(angle) < 0.14 ? 0xfff1bd : colors.orange)
        buffer.setXYZ(i, color.r, color.g, color.b)
      }
      geo.setAttribute('color', buffer)
      if (!materials.has('tread'))
        materials.set('tread', new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }))
    } else if (p.id.startsWith('nip-ear')) {
      const shape = new T.Shape()
      shape.moveTo(-h / 2, -l / 2)
      shape.lineTo(h / 2, -l / 2)
      shape.lineTo(h / 2, l / 2)
      shape.lineTo(-h / 2, l / 2)
      shape.closePath()
      const bore = new T.Path()
      bore.absarc(p.id.match(/-1x-?1$/) ? 1.4 : -1.4, 0, 0.4, 0, 2 * Math.PI, false)
      shape.holes.push(bore)
      geo = new T.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 18 })
        .translate(0, 0, -w / 2)
        .rotateY(Math.PI / 2)
    } else if (p.shape === 'stylus') {
      const r = w / 2
      const points = Array.from({ length: 25 }, (_, i) => {
        const a = (i * Math.PI) / 48
        return new T.Vector2(r * Math.sin(a), r * (1 - Math.cos(a)) - h / 2)
      })
      points.push(new T.Vector2(r, h / 2), new T.Vector2(0, h / 2))
      geo = new T.LatheGeometry(points, 48).rotateX(Math.PI / 2)
    } else if (p.shape === 'bolt')
      geo = new T.CylinderGeometry(h / 2, h / 2, w, 24).rotateZ(Math.PI / 2)
    else if (p.shape === 'ball') geo = new T.SphereGeometry(w / 2, 36, 24)
    else if (p.id.startsWith('draw-stem')) {
      // Angular index on the rod. The marker has no additional thickness.
      geo = new T.CylinderGeometry(w / 2, w / 2, h, 96).rotateX(Math.PI / 2)
      const pos = geo.getAttribute('position'),
        ink = new T.Color()
      const buffer = new T.BufferAttribute(new Float32Array(3 * pos.count), 3)
      for (let i = 0; i < pos.count; i++) {
        const angle = Math.atan2(pos.getX(i), -pos.getY(i))
        ink.set(Math.abs(angle) < 0.115 ? 0x203e3a : colors.steel)
        buffer.setXYZ(i, ink.r, ink.g, ink.b)
      }
      geo.setAttribute('color', buffer)
      if (!materials.has('rod'))
        materials.set('rod', new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }))
    } else if (/^turn-\d-bearing/.test(p.id)) {
      // Same 4.7 x 3.4 through-slot as B10-bushing.stl, along Y.
      const shape = new T.Shape()
      shape.moveTo(-h / 2, -l / 2)
      shape.lineTo(h / 2, -l / 2)
      shape.lineTo(h / 2, l / 2)
      shape.lineTo(-h / 2, l / 2)
      shape.closePath()
      const hole = new T.Path()
      hole.absarc(0, 1.15, 1.7, 0, Math.PI, false)
      hole.absarc(0, -0.15, 1.7, Math.PI, 2 * Math.PI, false)
      hole.closePath()
      shape.holes.push(hole)
      geo = new T.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 24 })
        .translate(0, 0, -w / 2)
        .rotateY(Math.PI / 2)
    } else if (p.id === 'fork-cassette') {
      const outline = new T.Shape()
      outline.moveTo(-3, -6).lineTo(3, -6).lineTo(3, 6).lineTo(-3, 6).closePath()
      const bore = new T.Path()
      bore.absarc(0, 0, 2.05, 0, 2 * Math.PI, true)
      outline.holes.push(bore)
      geo = new T.ExtrudeGeometry(outline, { depth: l, bevelEnabled: false })
        .translate(0, 0, -l / 2)
        .rotateX(Math.PI / 2)
    } else if (p.shape === 'box') geo = new RoundedBoxGeometry(w, l, h, 1, Math.min(w, l, h) * 0.09)
    else if (p.shape === 'plate') {
      const outline = new T.Shape()
      outline.moveTo(-18, -14)
      outline.lineTo(18, -14)
      outline.quadraticCurveTo(21, -14, 21, -11)
      outline.lineTo(21, 11)
      outline.quadraticCurveTo(21, 14, 18, 14)
      outline.lineTo(-18, 14)
      outline.quadraticCurveTo(-21, 14, -21, 11)
      outline.lineTo(-21, -11)
      outline.quadraticCurveTo(-21, -14, -18, -14)
      for (const x of [-15, 15]) {
        const hole = new T.Path()
        hole.absarc(x, 0, 1.7, 0, 2 * Math.PI, true)
        outline.holes.push(hole)
      }
      const slot = new T.Path()
      slot.absarc(0, 5, 3.3, Math.PI, 0, true)
      slot.absarc(0, -5, 3.3, 0, -Math.PI, true)
      outline.holes.push(slot)
      geo = new T.ExtrudeGeometry(outline, { depth: h, bevelEnabled: false }).translate(
        0,
        0,
        -h / 2,
      )
    } else if (p.shape === 'wheel') geo = new T.CylinderGeometry(w / 2, w / 2, l, 36)
    else
      geo = new T.CylinderGeometry(
        p.id.endsWith('cup') ? 2.9 : w / 2,
        w / 2,
        p.group === 'socket' ? 1 : h,
        32,
      ).rotateX(Math.PI / 2)
    if (!materials.has(p.paint))
      materials.set(
        p.paint,
        new T.MeshStandardMaterial({
          color: colors[p.paint],
          roughness: 0.62,
          metalness: p.paint === 'steel' ? 0.36 : 0.06,
        }),
      )
    const part = new T.Mesh(
      geo,
      materials.get(
        p.id.startsWith('draw-stem') ? 'rod' : p.id.startsWith('nip-roller') ? 'tread' : p.paint,
      ),
    )
    part.castShadow = part.receiveShadow = true
    part.name = p.id
    hardware.add(part)
    return part
  }
  let turning = trial?.turn?.all[0]
  const parts = turning ? turnParts(turning) : trial ? cell(trial.plan.nodes[0]) : machine(initial),
    objects = parts.map(node)
  const holes = new T.InstancedMesh(
    new T.CircleGeometry(1.18, 10),
    new T.MeshBasicMaterial({ color: 0x65797e }),
    17 ** 2,
  )
  let n = 0
  for (let i = -8; i <= 8; i++)
    for (let j = -8; j <= 8; j++)
      holes.setMatrixAt(n++, new T.Matrix4().makeTranslation(13 * i, 13 * j, 0.03))
  scene.add(holes)
  const parkedTools = drawRig()
  const drawNodes = formSheet ? parkedTools.map(node) : []
  const receiver = batch ? storage(0) : outputRig()
  const outputNodes = formSheet ? receiver.map(node) : []
  const rests = cage().parts
  const braceNodes = withBrace ? rests.map(node) : []
  const pressNodes = formSheet ? nipRig().map(node) : []
  const pre = formSheet && formScene(scene, node, formSheet, batch)
  const parked = gather && gatherAt(27, gather)
  const gripper = gather && gatherScene(scene, node, gather)
  const infeed = magazine && feederScene(scene, node, magazine)
  const bay = trial ? null : foldingBay(scene, node)
  const score = trial ? null : scoreScene(scene)
  const paper = makePaper(crane)
  scene.add(paper.mesh)
  const paper72 = trial && displaySheet(trial.sheet, scene, trial.turn?.path)
  let live = trial?.plan.nodes[0]
  let index = 0
  function sheetUpdate() {
    if (!trial || !paper72 || !live) return
    objects.forEach((o) => {
      o.visible =
        o.name !== 'tool1-cup' &&
        o.name !== 'handoff-lower' &&
        o.name !== 'socket-cup' &&
        o.name !== 'catch-cup' &&
        !(o.name.startsWith('socket-plunger') && o.scale.z === 0) &&
        !(
          mode === 'section' &&
          (o.name.startsWith('finger') ||
            o.position.x > 100 ||
            (turning && o.name.startsWith('turn-') && o.position.x > 0))
        )
    })
    const nodes = trial.turn?.all.map((t) => t.drive) ?? trial.plan.nodes
    paper72.draw(
      live,
      nodes[Math.floor(index)],
      nodes[Math.ceil(index)],
      index % 1,
      mode === 'section',
      turning,
    )
  }
  let q = initial,
    mode: View = 'all',
    show = true
  let target = new T.Vector3()
  function render() {
    if (paper.mesh.visible)
      paper.update(
        crane.simulate(q.paper),
        q.paper,
        cam.position.clone().sub(orbit.target).normalize(),
      )
    // In the side cut the A station would obscure the tip near its apex.
    // Restore visibility immediately so orbiting the complete cell is unchanged.
    const hidden =
      mode === 'profile' &&
      q.form !== undefined &&
      ((q.form >= liftAt && q.form <= heldAt) || (q.form >= landedAt && q.form <= withdrawAt))
        ? hardware.children.filter((p) => p.visible && p.position.x < -96)
        : []
    for (const part of hidden) part.visible = false
    renderer.render(scene, cam)
    for (const part of hidden) part.visible = true
  }
  function focus() {
    const prev = target
    const b = q.tray
    const leaf = q.leaf === undefined ? null : leafAt(q.leaf)
    const tip = head(q, 1)
    target =
      turning && mode !== 'dock'
        ? mode === 'shoe'
          ? world(turning, turning.hands[1].point)
          : mode === 'corner'
            ? new T.Vector3(0, -36, d.deck + 69)
            : new T.Vector3(0, 13, turning.height + d.deck + 4)
        : live
          ? mode === 'dock'
            ? new T.Vector3(0, -90, 155)
            : mode === 'section'
              ? new T.Vector3(0, 6, 92)
              : mode === 'shoe'
                ? new T.Vector3(0, live.upper.y, live.upper.z + d.deck)
                : new T.Vector3(0, -6, 98)
          : mode === 'take' && q.form !== undefined
            ? new T.Vector3(
                d.pitch,
                formAt(q.form).takeHold ? formAt(q.form).takeY : 0,
                124 + formAt(q.form).takeZ,
              )
            : mode === 'seal' && q.form !== undefined
              ? new T.Vector3(formAt(q.form).sx, formAt(q.form).sy, formAt(q.form).sz + 3)
              : mode === 'edge'
                ? new T.Vector3(0, -14, 135)
                : mode === 'profile' &&
                    q.form !== undefined &&
                    q.form >= landedAt &&
                    q.form <= withdrawAt
                  ? new T.Vector3(0, -31, 125)
                  : mode === 'form' || mode === 'profile'
                    ? new T.Vector3(
                        b,
                        0,
                        (mode === 'profile' ? 98 : 92) +
                          (q.form === undefined ? 0 : formAt(q.form).sheetZ - 80),
                      )
                    : mode === 'gather'
                      ? new T.Vector3(b, 0, 102)
                      : mode === 'leaf'
                        ? new T.Vector3(leaf?.x ?? foldStation.x, 0, leaf ? leaf.z - 13 : 118)
                        : mode === 'nib'
                          ? new T.Vector3(-d.pitch + q.x, q.y, d.deck + 1)
                          : mode === 'press'
                            ? new T.Vector3(-d.pitch, 0, d.deck - 12)
                            : mode === 'shoe'
                              ? new T.Vector3(tip.x, tip.y, tip.z + 25)
                              : mode === 'work'
                                ? new T.Vector3(b, 0, 110)
                                : new T.Vector3(trial ? 0 : -190, trial ? 0 : -24, 155)
    if (infeed && (mode === 'all' || mode === 'top')) target.set(-355, batch ? -194 : -80, 82)
    if (mode === 'feed' && q.feed) target.set(q.feed.arm.x - 18, 0, q.feed.arm.z + 24)
    if (mode === 'output' && q.release !== undefined) {
      const o = q.batch === undefined ? outputAt(q.release) : deposit(q.batch, q.release)
      target.set(
        d.pitch,
        batch ? (q.release >= 8 ? -582 : o.paper[1] - 36) : o.paper[1] - 14,
        107 + (o.paper[2] - 124) * 0.45,
      )
    }
    if (mode === 'draw') target.set(0, 12, 138)
    if (mode === 'brace') {
      const { tipY, upper, lower } = braceAt(q.braceStroke ?? 0)
      target.set(0, tipY + 6, (upper + lower) / 2)
    }
    if (mode === 'nip' && q.pressStroke !== undefined) {
      const wheel = nipAt(q.pressStroke)
      target.set(4, wheel.y, (wheel.lo + wheel.hi) / 2)
    }
    const v = target.clone().sub(prev)
    cam.position.add(v)
    orbit.target.add(v)
  }
  let holdFault = false,
    sideFault = false
  let retain = false
  let failure: string | undefined
  function update(
    next: Stop,
    reference: boolean,
    fault = false,
    lostSide = false,
    failedGate?: string,
    keepSample = false,
  ) {
    retain = keepSample
    failure = failedGate
    sideFault = lostSide
    holdFault = fault
    q = next
    show = reference
    const now = turning ? turnParts(turning) : live ? cell(live) : machine(q)
    objects.forEach((o, i) => {
      o.position.fromArray(now[i].center)
      if (turning && rotating(now[i])) {
        o.rotation.y = turning.angle
        o.position.copy(world(turning, o.position))
      }
      if (now[i].group === 'socket') o.scale.z = now[i].size[2]

      if (o.name.endsWith('quill')) o.scale.z = now[i].size[2] / parts[i].size[2]
      if (o.name.endsWith('roller')) o.rotation.y = q.tray === -d.pitch ? -q.x / 9 : 0
    })
    const cut =
      mode === 'profile' &&
      q.form !== undefined &&
      ((q.form >= liftAt && q.form <= heldAt) || (q.form >= landedAt && q.form <= withdrawAt))
    const flat = !live && q.op <= 1
    if (!live)
      for (const o of objects) {
        o.visible =
          !(
            (mode === 'press' || mode === 'nib') &&
            /^(tool0-|y0-|x0-)/.test(o.name) &&
            o.name !== 'tool0-stylus'
          ) &&
          !(cut && o.name.startsWith('finger-1')) &&
          !(q.form !== undefined && o.name === 'tool1-cup') &&
          !(flat && !q.feed && show && o.name === 'tray-backing')
      }
    score?.update(q, flat && !q.feed && show, mode === 'nib')
    infeed?.update(q.feed, q.batch)
    bay?.update(q.leaf, show, q.feed?.arm)
    if (q.form !== undefined) {
      const lower = formAt(q.form).tongue
      gripper?.update(lower ? gatherAt(27 + lower, gather!) : parked!, false, holdFault, true)
    } else
      gripper?.update(q.gather === undefined ? null : gatherAt(q.gather, gather!), show, holdFault)
    if (formSheet) {
      const tools =
        q.drawStroke === undefined
          ? parkedTools
          : q.drawStroke > drawEnd
            ? drawRig(...sideHeads(formSheet, q.drawStroke))
            : drawRig(drawCenter(formSheet, q.drawStroke))
      const yaw = headYaw(formSheet, q.drawStroke ?? 0)
      tools.forEach((p, i) => {
        if (p.id.startsWith('draw-stem') || p.id.startsWith('draw-tip'))
          drawNodes[i].rotation.z = yaw[p.id.endsWith('-1') ? 1 : 0]
        drawNodes[i].position.fromArray(p.center)
        if (p.id.startsWith('draw-tip')) {
          const k = q.drawStroke ?? 0
          const feed =
            k > drawEnd && k < sideEnd && p.id === (k < sideSwitch ? 'draw-tip1' : 'draw-tip-1')
          drawNodes[i].material = materials.get(feed ? 'orange' : 'teal')!
        }
      })
    }
    if (outputNodes.length) {
      const nest = q.release === undefined ? undefined : outputAt(q.release)
      const shelf = batch
        ? storage(q.batch ?? 0, q.release)
        : nest
          ? outputRig(nest.y, nest.extension)
          : receiver
      shelf.forEach(({ center, size }, i) => {
        outputNodes[i].position.fromArray(center)
        outputNodes[i].scale.z = size[2] / receiver[i].size[2]
      })
    }
    if (pressNodes.length) {
      const angle = rollAt(q.pressStroke ?? 0)
      const guide = withBrace ? cage(q.pressStroke, q.braceStroke) : undefined
      guide?.parts.forEach((p, i) => {
        const part = braceNodes[i]
        part.position.fromArray(p.center)
        part.scale.y = p.size[1] / rests[i].size[1]
      })
      const rig = guide?.frame ?? nipRig(q.pressStroke)
      rig.forEach((p, i) => {
        const node = pressNodes[i]
        node.position.fromArray(p.center)
        if (p.id.startsWith('nip-roller'))
          node.rotation.x = p.id.startsWith('nip-roller1') ? angle.upper : angle.lower
      })
    }
    pre?.update(
      q.form,
      show,
      holdFault,
      sideFault,
      cut,
      failure,
      q.gather === 28 || (q.op >= 3 && q.op <= 7),
      retain,
      q.closing,
      mode === 'seal' || mode === 'nip' || mode === 'brace',
      q.release,
      q.batch,
    )
    holes.visible = !!trial
    paper.mesh.visible =
      !live &&
      !flat &&
      q.form === undefined &&
      q.leaf === undefined &&
      q.gather === undefined &&
      show &&
      q.paper > 0
    sheetUpdate()
    paper.mesh.position.set(q.tray, 0, d.deck + paperHeight(q))
    holes.position.set(q.tray, 0, d.deck)
    focus()
    render()
  }
  function resize() {
    const w = el.clientWidth,
      h = el.clientHeight
    if (w * h === 0) return
    renderer.setSize(w, h, false)
    const range =
      turning && mode !== 'dock'
        ? mode === 'shoe'
          ? [115, 117]
          : mode === 'corner'
            ? [92, 92]
            : [300, 288]
        : live
          ? mode === 'dock'
            ? [1120, 850]
            : mode === 'section'
              ? [242, 209]
              : mode === 'shoe'
                ? [94, 100]
                : [280, 250]
          : mode === 'leaf'
            ? [422, 395]
            : mode === 'take'
              ? [311, 264]
              : mode === 'seal'
                ? [25, 22]
                : mode === 'draw'
                  ? [66, 53]
                  : mode === 'nip'
                    ? [70, 52]
                    : mode === 'edge'
                      ? [124, 108]
                      : mode === 'form'
                        ? [276, 242]
                        : mode === 'profile'
                          ? q.form !== undefined && q.form >= landedAt
                            ? [112, 104]
                            : [206, 180]
                          : mode === 'gather'
                            ? [310, 268]
                            : mode === 'nib'
                              ? [30, 29]
                              : mode === 'press'
                                ? [293, 316]
                                : mode === 'shoe'
                                  ? [115, 125]
                                  : mode === 'work'
                                    ? [410, 405]
                                    : mode === 'top'
                                      ? [1370, 980]
                                      : [1490, 1000]
    if (mode === 'brace') range.splice(0, 2, 84, 62)
    if (mode === 'output') range.splice(0, 2, batch ? 570 : 388, batch ? 488 : 315)
    if (mode === 'feed') range.splice(0, 2, 470, 420)
    if (infeed && (mode === 'all' || mode === 'top'))
      range.splice(0, 2, mode === 'top' ? 1670 : batch ? 2000 : 1790, batch ? 1440 : 1050)
    const scale = Math.max(range[0] / w, range[1] / h) / 2
    Object.assign(cam, { left: -w * scale, right: w * scale, top: h * scale, bottom: -h * scale })
    cam.updateProjectionMatrix()
    render()
  }
  function view(v: View) {
    mode = v
    if (!trial) update(q, show, holdFault, sideFault, failure, retain)
    else sheetUpdate()
    focus()
    orbit.target.copy(target)
    cam.position
      .copy(target)
      .add(
        turning && v === 'work'
          ? new T.Vector3(810, -906, 545)
          : turning && v === 'corner'
            ? new T.Vector3(965, -440, 95)
            : turning && v === 'shoe'
              ? new T.Vector3(-470, 920, 430)
              : v === 'section'
                ? new T.Vector3(1240, -12, 10)
                : live && v === 'shoe'
                  ? new T.Vector3(950, -570, 175)
                  : live && v === 'work'
                    ? new T.Vector3(975, -780, 477)
                    : v === 'feed'
                      ? new T.Vector3(-540, -1020, 870)
                      : v === 'output'
                        ? batch
                          ? new T.Vector3(1130, -625, 980)
                          : new T.Vector3(880, -1100, 680)
                        : v === 'take'
                          ? new T.Vector3(670, -1020, 740)
                          : v === 'draw'
                            ? new T.Vector3(0, -540, 1350)
                            : v === 'nip'
                              ? new T.Vector3(760, -1020, 335)
                              : v === 'seal'
                                ? new T.Vector3(-1020, -360, 385)
                                : v === 'edge'
                                  ? new T.Vector3(99, -1180, 560)
                                  : v === 'form'
                                    ? new T.Vector3(790, -950, 495)
                                    : v === 'profile'
                                      ? new T.Vector3(-950, -69, 77)
                                      : v === 'gather'
                                        ? new T.Vector3(-980, -570, 510)
                                        : v === 'leaf'
                                          ? new T.Vector3(-675, -1050, 555)
                                          : v === 'nib'
                                            ? new T.Vector3(250, -580, 620)
                                            : v === 'press'
                                              ? new T.Vector3(350, -510, 1180)
                                              : v === 'top'
                                                ? new T.Vector3(0, -0.01, 1450)
                                                : v === 'shoe'
                                                  ? new T.Vector3(395, -820, 245)
                                                  : new T.Vector3(493, -1290, 750),
      )
    // Section the foreground only in the close-up. The parked carriage
    // otherwise covers both contact patches, even when the rods clear it.
    cam.far = v === 'brace' ? 1202.2 : 4500
    cam.near = v === 'draw' ? cam.position.distanceTo(target) - 40 : 0.1
    if (v === 'brace') {
      cam.position.copy(target).add(new T.Vector3(1200, 0, 0))
      cam.near = 1197.8
    }
    cam.zoom = 1
    orbit.update()
    resize()
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(el)
  orbit.addEventListener('change', render)
  update(initial, true)
  view(trial ? 'work' : 'all')
  return {
    update,
    view,
    drive(t: number) {
      if (!trial) throw Error('missing plan')
      index = t
      turning = trial.turn?.sample(t)
      live = turning?.drive ?? trial.plan.at(t)
      update(dock(live), false)
    },
    dispose() {
      resizeObserver.disconnect()
      orbit.dispose()
      drawNodes.forEach((o) => o.geometry.dispose())
      outputNodes.forEach((o) => o.geometry.dispose())
      pressNodes.forEach((o) => o.geometry.dispose())
      braceNodes.forEach((o) => o.geometry.dispose())
      pre?.dispose()
      gripper?.dispose()
      infeed?.dispose()
      bay?.dispose()
      score?.dispose()
      paper.dispose()
      paper72?.dispose()
      objects.forEach((o) => o.geometry.dispose())
      materials.forEach((m) => m.dispose())
      floor.geometry.dispose()
      floor.material.dispose()
      holes.geometry.dispose()
      holes.material.dispose()
      holes.dispose()
      sun.shadow.dispose()
      renderer.dispose()
    },
  }
}
