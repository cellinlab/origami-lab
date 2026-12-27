import {
  AmbientLight,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Line,
  LineDashedMaterial,
  LineBasicMaterial,
  Points,
  PointsMaterial,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  type Corner,
  type Piece,
  meshSize,
  tutorialBorder,
  correlate,
  measuringLine,
  witness,
  reachKnot,
} from './corner.ts'
import { displayTrack } from './press.ts'
import { bodyMotion } from './body.ts'

export type FocusMode = Piece | 'both'
export function cornerScene(host: HTMLElement, wing: Corner, neck: Corner) {
  const path = correlate(wing, neck)
  const scene = new Scene()
  const renderer = new WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '两块厚纸的三维模型，拖动旋转，滚轮缩放')
  host.append(canvas)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 800)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.3
  controls.maxZoom = 48
  const draw = () => renderer.render(scene, camera)
  const key = new DirectionalLight(0xfff7ec, 2.3)
  key.position.set(-4, 4, 6)
  const fill = new DirectionalLight(0xf4fbff, 1.6)
  fill.position.set(5, -4, -4)
  scene.add(new AmbientLight(0xffffff, 1.65), key, fill)

  function make(field: Corner) {
    const sample = displayTrack(field, meshSize)
    const initial = sample(0)
    const { skin, n } = bodyMotion(initial, initial)
    const geometry = new BufferGeometry()
    geometry.setIndex(skin.flat())
    const colors = new Float32Array(n * 6)
    const pos = new Float32BufferAttribute(new Float32Array(n * 6), 3)
    const warm = field === wing
    for (let i = 0; i < n; i++) {
      new Color(warm ? 0xc44629 : 0x127871).toArray(colors, i * 3)
      new Color(warm ? 0xf6ae76 : 0x91d4c8).toArray(colors, (i + n) * 3)
    }
    geometry.setAttribute('position', pos)
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    const surface = new Mesh(
      geometry,
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
    )
    surface.frustumCulled = false
    const border = tutorialBorder(field.piece)
    const guide = new Line(
      new BufferGeometry(),
      new LineDashedMaterial({
        color: 0x2e2620,
        dashSize: 0.62,
        gapSize: 0.45,
        transparent: true,
        opacity: 0.78,
        depthTest: false,
        depthWrite: false,
      }),
    )
    guide.frustumCulled = false
    guide.renderOrder = 2
    scene.add(surface, guide)
    const box = new Box3()
    let prev = -1
    return {
      update(q: number, t: number, visible: boolean, trace: boolean) {
        surface.visible = visible
        guide.visible = visible && trace
        if (guide.visible) {
          guide.geometry.setFromPoints(border(t))
          guide.computeLineDistances()
        }
        if (q !== prev) {
          const { x, d } = sample(q)
          box.setFromPoints(x)
          for (let i = 0; i < n; i++) {
            const a = x[i],
              b = d[i]
            pos.setXYZ(i, a.x + b.x, a.y + b.y, a.z + b.z)
            pos.setXYZ(n + i, a.x - b.x, a.y - b.y, a.z - b.z)
          }
          pos.needsUpdate = true
          prev = q
        }
        return box
      },
      dispose() {
        geometry.dispose()
        surface.material.dispose()
        guide.geometry.dispose()
        guide.material.dispose()
      },
    }
  }
  const a = make(wing),
    b = make(neck)
  const segment = new BufferGeometry()
  const ink = { depthTest: false, depthWrite: false, transparent: true, color: 0x2c203e }
  const line = new Line(segment, new LineBasicMaterial(ink))
  const marks = new Points(segment, new PointsMaterial({ ...ink, size: 9, sizeAttenuation: false }))
  line.renderOrder = 3
  marks.renderOrder = 4
  line.frustumCulled = marks.frustumCulled = false
  scene.add(line, marks)
  let radius = 30
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    const scale = radius / Math.min(w, h)
    camera.top = h * scale
    camera.bottom = -camera.top
    camera.right = w * scale
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', draw)
  let prior: FocusMode | undefined
  function update(k: number, focus: FocusMode, trace: boolean) {
    const state = path.sample(k)
    line.visible = marks.visible = focus === 'both' && (k === witness.k || k === reachKnot)
    if (line.visible) segment.setFromPoints(measuringLine(wing, neck, state, k))
    const wa = a.update(state.wing, state.time, focus !== 'neck', trace)
    const nb = b.update(state.neck, state.time, focus !== 'wing', trace)
    const box = focus === 'wing' ? wa : focus === 'neck' ? nb : wa.clone().union(nb)
    const center = box.getCenter(new Vector3())
    camera.position.add(center).sub(controls.target)
    controls.target.copy(center)
    radius = focus === 'both' ? box.getSize(new Vector3()).length() * 0.62 : 28
    if (!prior) camera.position.set(82, 33, 204).add(center)
    if (prior !== focus) camera.zoom = 1
    prior = focus
    controls.update()
    resize()
  }
  return {
    update,
    reset(side: boolean) {
      camera.position
        .copy(controls.target)
        .add(side ? new Vector3(212, 0, 0) : new Vector3(0, 0, 212))
      camera.zoom = 1
      controls.update()
      resize()
    },
    dispose() {
      controls.removeEventListener('change', draw)
      observer.disconnect()
      controls.dispose()
      segment.dispose()
      line.material.dispose()
      marks.material.dispose()
      a.dispose()
      b.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
