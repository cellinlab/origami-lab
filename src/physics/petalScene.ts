import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Points,
  PointsMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { correctionPoint, correctionKnot, foldAtMarks, contactReading } from './relieve.ts'
import { outline } from './petalSection.ts'
import { bodyMotion } from './body.ts'
import { displayTrack } from './press.ts'
import {
  resolution as baseResolution,
  reliefResolution,
  type Petal,
  gatherKnot,
  gatherPoint,
  witnessKnot,
  witnessPoint,
} from './petal.ts'

export function petalScene(
  host: HTMLElement,
  path: Pick<Petal, 'count' | 'points' | 'at' | 'fork' | 'open' | 'held'>,
  probe?: Vector3,
) {
  const scene = new Scene(),
    renderer = new WebGLRenderer({ alpha: true, antialias: true })
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '一张有厚度的方纸，拖动旋转，滚轮缩放')
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.append(canvas)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 900)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.4
  controls.maxZoom = 36
  const draw = () => renderer.render(scene, camera)
  const key = new DirectionalLight(0xfff7ec, 2.05),
    fill = new DirectionalLight(0xf5faff, 1.25)
  key.position.set(-3, 5, 7)
  fill.position.set(6, 0, -4)
  scene.add(new AmbientLight(0xffffff, 1.52), key, fill)
  const relief = path.fork !== null && !probe
  const resolution = relief || probe ? reliefResolution : baseResolution
  const sample = displayTrack(path, resolution)
  const start = sample(0)
  const { skin, n } = bodyMotion(start, start)
  const geometry = new BufferGeometry(),
    pos = new Float32BufferAttribute(new Float32Array(n * 6), 3)
  geometry.setIndex(skin.flat())
  const colors = new Float32Array(n * 6)
  const front = new Color(0xd44727),
    back = new Color(0xffbc82)
  for (let j = 0; j < n; j++) {
    front.toArray(colors, 3 * j)
    back.toArray(colors, 3 * (j + n))
  }
  geometry.setAttribute('position', pos)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const sheet = new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
  )
  sheet.frustumCulled = false
  const pathPoints = Array.from(
    { length: path.count - path.open + 1 },
    (_, i) => path.points(i + path.open)[0],
  )
  const trace = new Line(
    new BufferGeometry().setFromPoints(pathPoints),
    new LineBasicMaterial({
      color: 0x833319,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
      depthWrite: false,
    }),
  )
  const ideal = Array.from(
    { length: 101 },
    (_, i) =>
      new Vector3(
        0,
        75 - 75 / Math.SQRT2 - 75 * Math.cos((Math.PI * i) / 100),
        75 * Math.sin((Math.PI * i) / 100),
      ),
  )
  const guide = new Line(
    new BufferGeometry().setFromPoints(ideal),
    new LineDashedMaterial({
      color: 0x69645f,
      dashSize: 1.65,
      gapSize: 1.2,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      depthTest: false,
    }),
  )
  guide.computeLineDistances()
  guide.geometry.computeBoundingBox()
  // This ruler connects two fixed material points on opposite edges.
  const ends = new Float32BufferAttribute(new Float32Array(6), 3)
  const ruler = new Line(
    new BufferGeometry().setAttribute('position', ends),
    new LineBasicMaterial({
      color: 0x203385,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )
  ruler.frustumCulled = false
  ruler.renderOrder = 2
  const marks = new BufferGeometry(),
    dots = new Points(
      marks,
      new PointsMaterial({
        size: 10,
        vertexColors: true,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        sizeAttenuation: false,
      }),
    )
  const tint = [
    0x70260f,
    0x007d80,
    0x007d80,
    0x007d80,
    0x203385,
    0x203385,
    ...(relief ? [0xfffcf1, 0xfffcf1, 0x1c253b, 0x1c253b] : []),
    0x552eb5,
  ]
  marks.setAttribute(
    'color',
    new Float32BufferAttribute(
      tint.flatMap((c) => new Color(c).toArray()),
      3,
    ),
  )
  marks.setAttribute('position', new Float32BufferAttribute(new Float32Array(tint.length * 3), 3))
  dots.frustumCulled = false
  dots.renderOrder = 3
  trace.renderOrder = 2
  guide.renderOrder = 1
  const windowFrame = new Line(
    new BufferGeometry().setFromPoints(outline),
    new LineBasicMaterial({
      color: 0xffe45a,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )
  windowFrame.renderOrder = 2
  scene.add(sheet, trace, guide, dots, ruler, windowFrame)
  const beam = new Line(
    new BufferGeometry().setFromPoints([new Vector3(0, 0, -25), new Vector3(0, 0, 32)]),
    new LineBasicMaterial({
      color: 0x6637ac,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    }),
  )
  beam.visible = false
  beam.renderOrder = 4
  const crossings = new Points(
    new BufferGeometry().setAttribute(
      'position',
      new Float32BufferAttribute(new Float32Array(30), 3),
    ),
    new PointsMaterial({
      color: 0x552395,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      size: 10,
      sizeAttenuation: false,
    }),
  )
  crossings.frustumCulled = false
  crossings.renderOrder = 5
  beam.add(crossings)
  scene.add(beam)
  function column(x: number, y: number, depths: number[]) {
    beam.visible = true
    beam.position.set(x, y, 0)
    const attr = crossings.geometry.getAttribute('position')
    depths.forEach((z, i) => attr.setXYZ(i, 0, 0, z))
    attr.needsUpdate = true
    crossings.geometry.setDrawRange(0, depths.length)
  }
  let radius = 80
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    const r = radius / Math.min(w, h)
    camera.top = r * h
    camera.bottom = -camera.top
    camera.right = r * w
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', draw)
  function reset(direction: 'front' | 'side' | 'orbit') {
    controls.target.set(0, 0, 0)
    camera.position
      .fromArray(
        ({ front: [0, 0, 1], side: [1, 0, 0], orbit: [1, 0.38, 0.92] } as const)[direction],
      )
      .normalize()
      .multiplyScalar(380)
    camera.zoom = 1
    controls.update()
    resize()
  }
  reset('orbit')
  let last = -1,
    visible = false
  function update(k: number, guides: boolean) {
    windowFrame.visible = guides && !probe && path.fork !== null && k >= path.fork
    ruler.visible = guides
    guide.visible = guides
    trace.visible = guides
    trace.geometry.setDrawRange(0, Math.max(0, Math.floor(k) - path.open + 1))
    if (k !== last || guides !== visible) {
      visible = guides
      const { x, d } = sample(k / path.count)
      for (let j = 0; j < n; j++) {
        const a = x[j],
          b = d[j]
        pos.setXYZ(j, a.x + b.x, a.y + b.y, a.z + b.z)
        pos.setXYZ(j + n, a.x - b.x, a.y - b.y, a.z - b.z)
      }
      pos.needsUpdate = true
      const witness =
        probe ??
        (k === witnessKnot
          ? witnessPoint
          : relief
            ? k === correctionKnot
              ? correctionPoint
              : null
            : k === gatherKnot && path.count > path.held
              ? gatherPoint
              : null)
      const points = path.points(k).slice(0, 5)
      const side = points[4]
      points.push(new Vector3(-side.x, side.y, side.z))
      ends.setXYZ(0, side.x, side.y, side.z)
      ends.setXYZ(1, -side.x, side.y, side.z)
      ends.needsUpdate = true
      if (relief && guides) {
        const state = path.at(k / path.count)
        const overlap = contactReading(state)
        points.push(...foldAtMarks(state).map((p) => p.pos), overlap.left, overlap.right)
      }
      if (witness && (guides || probe)) points.push(path.at(k / path.count).map(witness))
      const attr = marks.getAttribute('position')
      points.forEach((v, i) => attr.setXYZ(i, v.x, v.y, v.z))
      attr.needsUpdate = true
      marks.setDrawRange(probe && !guides ? 6 : 0, guides ? points.length : probe ? 1 : 4)
      geometry.computeBoundingBox()
      const bounds = geometry.boundingBox!
      if (guides) bounds.union(guide.geometry.boundingBox!)
      const center = bounds.getCenter(new Vector3())
      camera.position.add(center).sub(controls.target)
      controls.target.copy(center)
      radius = Math.max(58, bounds.getSize(new Vector3()).length() * 0.51)
      last = k
      resize()
    } else draw()
  }
  return {
    update,
    reset,
    column,
    dispose() {
      controls.removeEventListener('change', draw)
      observer.disconnect()
      controls.dispose()
      for (const obj of [sheet, trace, guide, dots, ruler, windowFrame, beam, crossings]) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
      renderer.dispose()
      canvas.remove()
    },
  }
}
