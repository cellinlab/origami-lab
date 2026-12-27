import { deposit, withoutOldRails, parkedSheet, type Lane } from './batch.ts'
import { outputAt } from './output.ts'
import { contactRing, skirt, outline } from './sideSeal.ts'
import { open } from './preform.ts'
import { takeRig, carried } from './take.ts'
import { rimBinding } from './reversePath.ts'
import { bridge, installedWorld, closingStop } from './bridge.ts'
import { rotating, rig as rotor } from './turnover.ts'
import { receivingRims } from './receiver.ts'
import { edgePoint } from './edgeCup.ts'
import { H } from '../models/crane/pattern.ts'
import {
  backHold,
  followAt,
  crestAt,
  edgeClear,
  edgeSeal,
  edgeHome,
  landedAt,
  formLast,
  station,
  detachAt,
  backSeal,
} from './preform.ts'
import { probeRig } from './probe.ts'
import * as T from 'three'
import type { Part } from './machine.ts'
import { datum, sites, type Site } from './preformMap.ts'
import { formAt, formRig, sequence, sealAt, trialKnot, liftAt, type Form } from './preform.ts'
import { type FormSheet, readSite, sectors, edgeCoordinate } from './preformSheet.ts'
import { indices } from './skins.ts'
import { travel } from './gather.ts'
import d from './dimensions.json' with { type: 'json' }

const headNames = ['left', 'right', 'crown', 'lower', 'prop'] as const
// Match wall vertices to the sheet's material triangles. The upper cup
// visits two sites in sequence, with the rigid stem parked between them.
function rimPoint(arm: (typeof headNames)[number], i: number, q: Form, v: Float64Array) {
  const site: Site = arm === 'crown' && q.y < 0 ? 'tip' : arm
  const isSide = site === 'left' || site === 'right',
    lower = site === 'lower',
    prop = site === 'prop'
  const engaged =
    (lower && q.lower) || (isSide ? q.sides : prop ? q.prop : site === 'tip' ? q.tip : q.top)
  const x = isSide ? q.sx * (site === 'right' ? 1 : -1) : 0
  const y = lower
    ? T.MathUtils.lerp(travel.lowerY, travel.receiverPark, q.tongue)
    : isSide
      ? q.sy
      : prop
        ? q.py
        : q.y
  const z = lower ? d.deck + travel.lowerSeat : isSide ? q.sz + 6 : prop ? q.pz - 3 : q.z + 8
  const up = !lower && !prop
  const a = (2 * Math.PI * i) / sectors,
    u = Math.cos(a),
    w = Math.sin(a) * (up ? 1 : -1)
  const r = sites[site][2]
  const root = isSide ? 1.5 : prop ? 2.3 : lower ? 3.8 : 2.9
  const free = new T.Vector3(
    x + r * u,
    y + r * w,
    lower ? z + 6.5 : isSide ? q.sz : prop ? q.pz : q.z,
  )
  const marker = readSite(v, site, i + 1)
  // The seating and venting stops have identical axes to their active neighbours.
  const on =
    engaged ||
    (site === 'tip' && q.k === trialKnot && q.z === sequence[liftAt].z) ||
    (isSide
      ? q.sz === sequence[6].sz
      : prop
        ? q.pz === sequence[4].pz
        : q.z === (site === 'tip' ? sequence[sealAt].z : sequence[4].z))
  return {
    base: new T.Vector3(x + u * root, y + w * root, z),
    contact: on ? marker : free,
    engaged,
  }
}

export function formScene(
  scene: T.Scene,
  create: (p: Part) => T.Mesh,
  sheet: FormSheet,
  batch = false,
) {
  const rig = (q: Form) => formRig(q).concat(probeRig(q))
  const nodes = rig(sequence[0]).map(create)
  const geo = new T.BufferGeometry()
  const faces = indices()
  geo.setIndex(faces.all)
  const flip = bridge(sheet)
  const endRims = receivingRims(sheet.skin(sequence[landedAt].k), faces.all.array)
  const bound = rimBinding(sheet.skin(sheet.last), faces.all.array, sequence[backSeal].y)
  const home = flip.parts(0)
  const hands = (q: Form) => (batch ? withoutOldRails(takeRig(flip, q)) : takeRig(flip, q))
  const takeNodes = hands(sequence[0]).map(create)
  const assembly = home.map((p) => {
    if (p.id === 'socket-cup' || p.id === 'catch-cup') return null
    return create(p)
  })
  const pos = new T.BufferAttribute(new Float32Array(225 * 225 * 6), 3)
  const rgb = new Float32Array(pos.array.length)
  for (let j = 0; j < 2; j++) {
    const c = new T.Color(j === 0 ? 0xffdda1 : 0xe49a4f)
    for (let k = (j * rgb.length) / 2; k < ((j + 1) * rgb.length) / 2; k += 3) c.toArray(rgb, k)
  }
  geo.setAttribute('position', pos)
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.85 }),
  )
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  mesh.position.z = datum
  scene.add(mesh)
  // Freeze the actual discharged mesh. The second blank can now move
  // independently without erasing the first one or changing its creases.
  const first = batch ? new T.Mesh(geo.clone(), mesh.material) : undefined
  if (first) {
    const g = first.geometry
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from(sheet.skin(sheet.last)), 3))
    g.computeVertexNormals()
    first.rotation.y = Math.PI
    first.position.fromArray(parkedSheet(0))
    first.castShadow = first.receiveShadow = true
    scene.add(first)
  }
  const cups = ([...headNames, 'frontSeat', 'rearSeat'] as const).map((name) => {
    const wall = new T.BufferGeometry()
    const ix: number[] = []
    for (let j = 0; j < sectors; j++) {
      const a = j * 2,
        b = (a + 2) % (sectors * 2)
      ix.push(a, a + 1, b, b, a + 1, b + 1)
    }
    wall.setIndex(ix)
    const p = new T.BufferAttribute(new Float32Array(sectors * 6), 3)
    wall.setAttribute('position', p)
    const cup = new T.Mesh(wall, new T.MeshStandardMaterial({ side: T.DoubleSide }))
    cup.frustumCulled = false
    scene.add(cup)
    return { cup, name, p }
  })
  const skirts = (['left', 'right'] as const).map((hand) => {
    const n = outline[hand].length
    const g = new T.BufferGeometry()
    const coords = new T.BufferAttribute(new Float32Array(n * 9), 3)
    g.setAttribute('position', coords)
    const tri: number[] = []
    for (let i = 0; i < n; i++)
      for (let j = 0; j < 2; j++) {
        const u = 3 * i + j,
          v = 3 * ((i + 1) % n) + j
        tri.push(u, v, u + 1, u + 1, v, v + 1)
      }
    g.setIndex(tri)
    const obj = new T.Mesh(g, new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.65 }))
    obj.frustumCulled = false
    scene.add(obj)
    return { hand, coords, obj }
  })
  // A dimension overlay, not a tie between the edges. The white mark
  // is the X=0 datum at the current Y,Z of the symmetric edge pair.
  const bar = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()])
  const measure = new T.Line(
    bar,
    new T.LineDashedMaterial({
      color: 0x7e2846,
      dashSize: 2,
      gapSize: 1,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    }),
  )
  measure.frustumCulled = false
  measure.renderOrder = 40
  scene.add(measure)
  const dots = [-1, 0, 1].map((sign) => {
    const dot = new T.Mesh(
      new T.SphereGeometry(sign ? 1.4 : 1.15, 16, 12),
      new T.MeshBasicMaterial({
        color: sign ? 0x9c1c45 : 0xffffff,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    )
    dot.renderOrder = 41
    scene.add(dot)
    return dot
  })
  let last = -1
  function update(
    t: number | undefined,
    show: boolean,
    fault: boolean,
    sideFault: boolean,
    cut: boolean,
    failure?: string,
    afterForm = false,
    retain = false,
    closing?: number,
    closeUp = false,
    release?: number,
    lane?: Lane,
  ) {
    const at = t ?? (afterForm ? formLast : 0)
    const q = formAt(at, failure)
    if (first) first.visible = lane === 1
    const nest =
      release === undefined
        ? undefined
        : lane === undefined
          ? outputAt(release)
          : deposit(lane, release)
    hands(nest?.take ?? q).forEach((p, i) => takeNodes[i].position.fromArray(p.center))
    rig(q).forEach((p, i) => nodes[i].position.fromArray(p.center))
    const section = cut
    flip.parts(t ?? 0, closing).forEach((p, i) => {
      const o = assembly[i]
      if (!o) return
      o.position.fromArray(installedWorld(p, q).center)
      if (p.id === 'fork-piston' || p.id.startsWith('fork-sole'))
        o.scale.z = p.size[2] / home[i].size[2]
      o.rotation.y = rotating(p) ? q.angle : 0
      o.visible = !(section && rotating(p) && o.position.x < 0)
    })
    mesh.rotation.y = nest || q.takeHold ? Math.PI : q.angle
    if (nest) mesh.position.fromArray(nest.paper)
    else if (q.takeHold) mesh.position.fromArray(carried(q))
    else mesh.position.set(q.cart, 0, q.sheetZ)
    const start = section && q.angle === 0 ? faces.half : 0
    geo.setDrawRange(start, section ? faces.half : faces.all.count)
    mesh.visible =
      !!nest || (t !== undefined && show && q.paper) || (q.takeHold && (show || retain))
    // Side and prop bellows remain fitted to the parked hardware.
    const u = closing ?? at
    const sample = (i: number) => (closing === undefined ? sequence[i] : closingStop(i))
    const l = sample(Math.floor(u)),
      r = sample(Math.ceil(u)),
      f = u % 1
    const a = sheet.skin(l.k, l.reverseK, l.curlK),
      b = sheet.skin(r.k, r.reverseK, r.curlK)
    measure.visible = !closeUp && mesh.visible && (q.step === 7 || closing !== undefined)
    for (const p of dots) p.visible = measure.visible
    if (measure.visible) {
      const end = (right: boolean) => {
        const value = (i: 0 | 1 | 2) =>
          T.MathUtils.lerp(edgeCoordinate(a, i, right), edgeCoordinate(b, i, right), f)
        return new T.Vector3(value(0), value(1), q.sheetZ + value(2))
      }
      const left = end(false),
        right = end(true)
      dots[0].position.copy(left)
      dots[1].position
        .copy(left)
        .lerp(right, right.x === left.x ? 0.5 : -left.x / (right.x - left.x))
      dots[2].position.copy(right)
      bar.attributes.position.setXYZ(0, left.x, left.y, left.z)
      bar.attributes.position.setXYZ(1, right.x, right.y, right.z)
      bar.attributes.position.needsUpdate = true
      measure.computeLineDistances()
    }
    if (mesh.visible && t !== undefined && t > crestAt && t < edgeClear) {
      // Dimension the actual free-edge material midpoints. Both marks
      // are on the same upper wing and move independently of the lips.
      const j = 3 * (112 + 225 * 224)
      const mid = (axis: number) => {
        const at = (v: Float64Array) => (v[j + axis] + v[j + axis + 3 * 225 ** 2]) / 2
        return T.MathUtils.lerp(at(a), at(b), f)
      }
      const x = Math.abs(mid(0)),
        y = mid(1),
        z = q.sheetZ - mid(2)
      dots.forEach((p, i) => {
        p.position.set((i - 1) * x, y, z)
        p.visible = true
      })
      measure.visible = true
      bar.attributes.position.setXYZ(0, -x, y, z)
      bar.attributes.position.setXYZ(1, x, y, z)
      bar.attributes.position.needsUpdate = true
      measure.computeLineDistances()
    } else if (mesh.visible && t !== undefined && t >= backHold && t <= followAt) {
      // Material centreline of the reverse wing. In the flattened square
      // the segment from the crown to the open corner spans 112 samples.
      const mark = (dot: T.Mesh, sample: number) => {
        const k = Math.floor(sample)
        const point = (j: number, axis: number) => {
          const i = 3 * j * 226 + axis
          const mid = (p: Float64Array) => (p[i] + p[i + 3 * 225 ** 2]) / 2
          return T.MathUtils.lerp(mid(a), mid(b), f)
        }
        const read = (axis: number) =>
          k === 224
            ? point(k, axis)
            : T.MathUtils.lerp(point(k, axis), point(k + 1, axis), sample - k)
        dot.visible = true
        dot.position.set(0, read(1), q.sheetZ - read(2))
      }
      mark(dots[0], 224)
      mark(dots[1], 112 + 56 * (1 - H))
    }
    const key = closing === undefined ? q.k + q.reverseK + q.curlK : -2 - closing
    if (mesh.visible && last !== key) {
      last = key
      for (let i = 0; i < a.length; i++) pos.array[i] = a[i] + (b[i] - a[i]) * f
      pos.needsUpdate = true
      geo.computeVertexNormals()
    }
    const frontSeal = t !== undefined && t >= 4 && t <= open + 8 && closing === undefined
    for (const { hand, coords, obj } of skirts) {
      obj.visible = frontSeal
      if (!frontSeal) continue
      const ring = contactRing(hand, a, b, f)
      skirt(hand, ring, q.sx, q.sy, q.sz).forEach((row, i) =>
        row.forEach((v, j) => coords.setXYZ(3 * i + j, v.x, v.y, v.z)),
      )
      coords.needsUpdate = true
      obj.geometry.computeVertexNormals()
      obj.material.color.set(sideFault ? 0xbe4921 : q.sides ? 0x00836b : 0x25383a)
    }
    for (const { cup, name, p } of cups) {
      cup.visible = t !== undefined || (name !== 'crown' && name !== 'lower')
      if (frontSeal && (name === 'right' || name === 'left')) cup.visible = false
      if (!cup.visible) continue
      if (name === 'frontSeat' || name === 'rearSeat') {
        cup.position.x = q.cart
        const rear = name === 'rearSeat'
        const cy = q.receiver + (rear ? rotor.rearY : rotor.frontY)
        const seat = station.land - rotor.landZ + (rear ? 38.5 : 60.7 - q.drop)
        const free = seat + (rear ? 6.5 : 8)
        endRims[Number(rear)].forEach((rim, i) => {
          const angle = (-i * 2 * Math.PI) / sectors,
            r = rear ? 1.85 : 3.8
          const height =
            q.receiver === 0 && q.angle === Math.PI && (q.paper || (q.takeHold && q.takeY === 0))
              ? Math.min(free, rim.z + q.sheetZ + q.takeZ - rotor.landZ)
              : free
          p.setXYZ(i * 2, r * Math.cos(angle), cy + r * Math.sin(angle), seat)
          p.setXYZ(i * 2 + 1, rim.x, rim.y + q.receiver, height)
        })
        cup.material.color.set(
          (rear ? q.landed : q.front) && (t ?? 0) >= landedAt ? 0x00836b : 0x25383a,
        )
        p.needsUpdate = true
        cup.geometry.computeVertexNormals()
        continue
      }
      if (
        (name === 'left' || name === 'right') &&
        t !== undefined &&
        t >= edgeSeal - 2 &&
        t <= edgeHome + 2
      ) {
        const side = name === 'right' ? 1 : -1
        // Follow material points on the outer skin. During vertical
        // approach and withdrawal the flexible lip only compresses.
        for (let i = 0; i < sectors; i++) {
          const c = edgePoint(a, side, i).lerp(edgePoint(b, side, i), f)
          c.z += q.sheetZ
          const dx = c.x - side * q.sx,
            dy = c.y - q.sy
          const h = Math.hypot(dx, dy)
          p.setXYZ(2 * i, side * q.sx + (1.5 * dx) / h, q.sy + (1.5 * dy) / h, q.sz + 6)
          p.setXYZ(2 * i + 1, c.x, c.y, Math.max(c.z, q.sz))
        }
        cup.material.color.set(sideFault ? 0xbe4921 : q.sides ? 0x00836b : 0x25383a)
        p.needsUpdate = true
        cup.geometry.computeVertexNormals()
        continue
      }
      if (name === 'crown' && q.angle === Math.PI && q.sheetZ === station.land && q.paper) {
        const next = bound(b)
        bound(a).forEach((v, i) => {
          const theta = (2 * Math.PI * i) / sectors,
            u = Math.cos(theta),
            w = Math.sin(theta)
          const touch = v.lerp(next[i], f)
          touch.z += station.land - rotor.landZ
          const free = new T.Vector3(4 * u, q.y + 4 * w, q.z)
          const s = T.MathUtils.clamp((q.z - touch.z) / 2, 0, 1)
          touch.lerp(free, s).setZ(Math.max(q.z, touch.z))
          p.setXYZ(i * 2, 2.9 * u, q.y + 2.9 * w, q.z + 8)
          p.setXYZ(i * 2 + 1, touch.x, touch.y, touch.z)
        })
        cup.material.color.set(q.tip ? 0x00836b : 0x25383a)
        p.needsUpdate = true
        cup.geometry.computeVertexNormals()
        continue
      }
      for (let i = 0; i < sectors; i++) {
        const left = rimPoint(name, i, l, a),
          right = rimPoint(name, i, r, b)
        // A04 vents at constant height, then extends only to its free rim.
        if (name === 'lower' && t !== undefined && t > detachAt - 1 && t <= detachAt + 1) {
          const v = readSite(sheet.skin(sequence[detachAt].k), 'lower', i + 1)
          const lift = Math.max(0, q.sheetZ - datum)
          const u = Math.min(1, lift / 2)
          const tip = v.clone().lerp(right.contact, u)
          tip.z = Math.min(v.z + lift, tip.z)
          left.contact.copy(tip)
          right.contact.copy(tip)
        }
        const x = left.base.lerp(right.base, f),
          y = left.contact.lerp(right.contact, f)
        p.setXYZ(2 * i, x.x, x.y, x.z)
        p.setXYZ(2 * i + 1, y.x, y.y, y.z)
        if (!i)
          cup.material.color.set(
            (sideFault && (name === 'right' || name === 'left')) || (fault && name === 'lower')
              ? 0xbe4921
              : right.engaged
                ? 0x00836b
                : 0x25383a,
          )
      }
      p.needsUpdate = true
      cup.geometry.computeVertexNormals()
    }
  }
  return {
    update,
    dispose() {
      first?.geometry.dispose()
      takeNodes.forEach((o) => o.geometry.dispose())
      assembly.forEach((o) => o?.geometry.dispose())
      nodes.forEach((o) => o.geometry.dispose())
      for (const ob of [
        mesh,
        measure,
        ...dots,
        ...skirts.map((s) => s.obj),
        ...cups.map((x) => x.cup),
      ]) {
        ob.geometry.dispose()
        ob.material.dispose()
      }
    },
  }
}
