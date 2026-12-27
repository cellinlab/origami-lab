import {
  Box3,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  Line,
  LineLoop,
  BufferGeometry,
  LineBasicMaterial,
  DataTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipMapLinearFilter,
} from 'three'
import { axialSign } from './wrap.ts'
import { rig } from './rig.ts'
import { drive, overlap, feedMesh, knots, witness, type Field } from './feed.ts'

export function feedScene(host: HTMLElement, data: Field) {
  const { mesh, camera, scene, controls, center, draw, recenter, fit, dispose } = rig(host)
  scene.scale.x = axialSign
  const paper = feedMesh()
  const { half, points, pairs } = paper
  const geometry = mesh.geometry
  geometry.setIndex(paper.faces)
  const pos = new Float32BufferAttribute(new Float32Array(points.length * 3), 3)
  const ink = new Float32BufferAttribute(new Float32Array(points.length * 2), 2)
  const colors = new Float32Array(points.length * 3)
  const edge = new Color(0xc7492c),
    front = new Color(0x167c73),
    rear = new Color(0x8fc6b6)
  points.forEach((_, i) =>
    (paper.old[i % half] ? edge : i < half ? front : rear).toArray(colors, i * 3),
  )
  geometry.setAttribute('position', pos)
  geometry.setAttribute('uv', ink)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  // A stripe every millimetre on the original paper. The two texture
  // coordinates are the two components of the material position. Use
  // planar X as the stripe phase so interpolation is exactly affine.
  const band = new Uint8Array(128 * 4).fill(255)
  for (let j = 0; j < 7; j++) band.fill(60, j * 4, j * 4 + 3)
  const texture = new DataTexture(band, 128, 1)
  texture.wrapS = RepeatWrapping
  texture.minFilter = LinearMipMapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  mesh.material.map = texture
  const circle = new SphereGeometry(1, 24, 16)
  const pins = [0xef9b00, 0x4252b7].map((color, i) => {
    const marker = new Mesh(
      circle,
      new MeshBasicMaterial({ color, depthTest: false, transparent: true }),
    )
    marker.renderOrder = i + 2
    scene.add(marker)
    return marker
  })
  const path = new Line(
    new BufferGeometry(),
    new LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }),
  )
  path.renderOrder = 1
  const ends = new Float32BufferAttribute(new Float32Array(6), 3)
  path.geometry.setAttribute('position', ends)
  path.frustumCulled = false
  scene.add(path)
  const frames = overlap().stack.map(({ edge }, i) => {
    const line = new LineLoop(
      new BufferGeometry(),
      new LineBasicMaterial({
        color: i === 0 ? 0xffed9c : i === 7 ? 0x103656 : 0x7eeaff,
        transparent: true,
        depthTest: false,
        opacity: i === 0 || i === 7 ? 1 : 0.76,
      }),
    )
    line.frustumCulled = false
    const attr = new Float32BufferAttribute(new Float32Array(3 * edge.length), 3)
    line.geometry.setAttribute('position', attr)
    scene.add(line)
    return { line, attr, edge }
  })
  const region = new Box3()
  const box = new Box3(),
    mid = new Vector3()
  let view: 'main' | 'side' | 'detail' | 'order' = 'main'
  function target() {
    const focus = view === 'detail'
    const order = view === 'order'
    path.visible = !order
    frames.forEach(({ line }) => (line.visible = order))
    pins.forEach((p) => (p.visible = !order))
    const radius = focus ? 0.016 : 0.42
    pins.forEach((p) => p.scale.setScalar(radius))
    if (focus) center.copy(pins[0].position).lerp(pins[1].position, 0.5)
    else if (order) region.getCenter(center)
    else center.copy(mid)
    center.multiply(scene.scale)
    recenter()
    fit(focus ? 0.43 : order ? 4.95 : box.getSize(new Vector3()).length() * 0.54)
  }
  function reset(mode: typeof view) {
    view = mode
    camera.zoom = 1
    const direction =
      mode === 'order'
        ? new Vector3(0.5, -0.86, 0.21)
        : mode === 'side'
          ? new Vector3(1, 0.018, 0.03)
          : mode === 'main'
            ? new Vector3(-0.5, -0.05, 1)
            : new Vector3(0.12, 0.04, -1)
    camera.position.copy(controls.target).addScaledVector(direction.normalize(), 300)
    camera.updateProjectionMatrix()
    target()
    draw()
  }
  function update(k: number, enabled: boolean) {
    const t = k / knots
    pos.array.set(paper.frame(k))
    pos.needsUpdate = true
    const s = enabled ? t : 0
    const { q, d } = data
    for (let i = 0; i < half; i++) {
      const [u, v] = pairs[i]
      ink.setXY(
        i,
        (q[u].x + q[v].x - s * (d[u].x + d[v].x)) / 2,
        (q[u].y + q[v].y - s * (d[u].y + d[v].y)) / 2,
      )
    }
    ink.array.copyWithin(2 * half, 0, 2 * half)
    ink.needsUpdate = true
    const { map } = drive(t)
    region.makeEmpty()
    for (const { edge, attr } of frames) {
      edge.forEach((point, i) => {
        const p = map(point)
        attr.setXYZ(i, p.x, p.y, p.z)
        region.expandByPoint(new Vector3(p.x, p.y, p.z))
      })
      attr.needsUpdate = true
    }
    const w = witness(data, t)
    for (const [j, v] of [w.fixed, w.moved].entries()) {
      pins[j].position.copy(v)
      ends.setXYZ(j, v.x, v.y, v.z)
    }
    ends.needsUpdate = true
    box.setFromArray(pos.array).getCenter(mid)
    target()
  }
  update(knots, true)
  reset('main')
  return {
    reset,
    update,
    dispose() {
      frames.forEach(({ line }) => {
        line.geometry.dispose()
        line.material.dispose()
      })
      texture.dispose()
      circle.dispose()
      pins.forEach((p) => p.material.dispose())
      path.geometry.dispose()
      path.material.dispose()
      dispose()
    },
  }
}
