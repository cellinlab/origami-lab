import {
  AmbientLight,
  MeshBasicMaterial,
  CylinderGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  LineBasicMaterial,
  LineSegments,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { heightLines, type Arch } from './arch.ts'
import { cornerSpread } from './corners.ts'
import { microscope, scaleMax } from './spacing.ts'
import type { SquareState } from './square.ts'
import { squareStart, startSheet } from './squareStart.ts'
import { bodyMotion, type Sheet } from './body.ts'
import { sheetAt, type Bend } from './prefold.ts'

export function prefoldScene(host: HTMLElement, paperZoom = 1) {
  const scene = new Scene(),
    renderer = new WebGLRenderer({ alpha: true, antialias: true })
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 800)
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '厚纸预折模型，可拖动旋转、滚轮缩放')
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  host.append(canvas)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.6
  controls.maxZoom = 1200
  const geometry = new BufferGeometry()
  const material = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.93,
  })
  const paper = new Mesh(geometry, material)
  paper.frustumCulled = false
  const ruler = new Mesh(
    new CylinderGeometry(0.004, 0.004, 1, 12),
    new MeshBasicMaterial({ color: 0x0880de }),
  )
  ruler.visible = false
  scene.add(ruler)
  // An overlay at the four displayed mid-surface corners. The dots have
  // no physical radius and never enter the paper mesh or the CCD input.
  const dot = new SphereGeometry(1, 16, 12)
  const pins = [0x005bb7, 0x005bb7, 0x01816c, 0x01816c].map((color) => {
    const pin = new Mesh(
      dot,
      new MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true }),
    )
    pin.renderOrder = 1
    pin.visible = false
    scene.add(pin)
    return pin
  })
  let cluster: ReturnType<typeof cornerSpread> | undefined
  const dimension = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({
      color: 0x00675f,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    }),
  )
  dimension.visible = false
  dimension.frustumCulled = false
  dimension.renderOrder = 1
  scene.add(dimension)
  const light = new DirectionalLight(0xfffcf2, 2.1)
  light.position.set(-100, 160, 230)
  const back = new DirectionalLight(0xfffbf2, 1.7)
  back.position.set(60, -100, -130)
  scene.add(paper, new AmbientLight(0xffffff, 1.64), light, back)

  function draw() {
    renderer.render(scene, camera)
  }
  controls.addEventListener('change', draw)
  const observer = new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!(w * h)) return
    const size = 120 / Math.min(w, h)
    Object.assign(camera, { left: -w * size, right: w * size, top: h * size, bottom: -h * size })
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    draw()
  })
  observer.observe(host)
  let follow = false,
    square = false
  let zoom: ReturnType<typeof microscope> | undefined
  function reset() {
    if (cluster) {
      follow = false
      camera.up.set(0, 1, 0)
      controls.target.copy(cluster.center)
      camera.position.copy(cluster.center).add(new Vector3(137, -155, 277))
      camera.zoom = 240 / Math.max(9, cluster.diameter * 1.7)
      camera.updateProjectionMatrix()
      controls.update()
      draw()
      return
    }
    if (zoom) {
      camera.up.copy(zoom.up)
      controls.target.copy(zoom.origin)
      camera.position.copy(zoom.origin).addScaledVector(zoom.view, 320)
      camera.zoom = 218
      camera.updateProjectionMatrix()
      controls.update()
      draw()
      return
    }
    follow = false
    controls.target.set(0, 0, 0)
    if (square) {
      camera.position.set(-78, -239, 318)
      camera.up.set(0, 1, 0)
    } else {
      camera.position.set(143, 127, 316)
      camera.up.set(0, 1, 0)
    }
    camera.zoom = paperZoom
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  reset()
  const front = new Color(0xda3526),
    reverse = new Color(0xede2cf),
    rim = new Color(0x743324)
  let active: Bend
  function focus() {
    if (square) {
      camera.position.set(0, -345, 0)
      camera.up.set(0, 0, 1)
      controls.target.set(0, 0, 0)
      camera.zoom = paperZoom
      camera.updateProjectionMatrix()
      controls.update()
      draw()
      return
    }
    follow = true
    const { axis, flip, w } = active
    const up = new Vector3(0, 1, 0)
    const d = axis.clone().applyAxisAngle(up, flip)
    const normal = new Vector3(0, 0, 1).applyAxisAngle(up, flip)
    controls.target.copy(active.map(new Vector3()))
    camera.position.copy(controls.target).addScaledVector(d, 340)
    camera.up.copy(normal)
    camera.zoom = 240 / (6 * w + 0.2)
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  let cached: ReturnType<typeof bodyMotion> | undefined
  const cool = new Color('#116662'),
    warm = new Color('#f4c56c'),
    hot = new Color('#bd2615')
  function paint(
    p: Bend,
    t: number,
    field?: SquareState,
    heat = false,
    detail = false,
    display?: Sheet,
    gap?: Parameters<typeof microscope>[1],
    corners = false,
    arch?: Arch,
  ) {
    const startMeasure = !!arch && !dimension.visible
    dimension.visible = !!arch
    if (arch) dimension.geometry.setFromPoints(heightLines(arch))
    const lastCluster = cluster
    cluster = undefined
    for (const pin of pins) pin.visible = false
    if (corners && display && !detail) {
      const n = Math.sqrt(display.count) - 1
      const points = [n, display.count - 1 - n, 0, display.count - 1].map((i) => display.x[i])
      cluster = cornerSpread(points)
      for (const [i, pin] of pins.entries()) {
        pin.visible = true
        pin.position.copy(points[i])
        pin.scale.setScalar(Math.max(6, cluster.diameter) * 0.018)
      }
      if (lastCluster) {
        const shift = cluster.center.clone().sub(lastCluster.center)
        controls.target.add(shift)
        camera.position.add(shift)
        // Keep the same relative framing while allowing manual zoom/pan.
        camera.zoom *= Math.max(9, lastCluster.diameter * 1.7) / Math.max(9, cluster.diameter * 1.7)
        camera.updateProjectionMatrix()
        controls.update()
      }
    }
    const previous = zoom
    zoom = field && detail ? microscope(field, gap) : undefined
    ruler.visible = !!zoom
    if (zoom) {
      ruler.position.copy(zoom.origin)
      ruler.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), zoom.up)
      ruler.scale.y = zoom.left.distanceTo(zoom.right)
    }
    if (
      t > 5 !== square ||
      !!zoom !== !!previous ||
      (zoom && previous && !zoom.origin.equals(previous.origin)) ||
      !!cluster !== !!lastCluster
    ) {
      square = t > 5
      reset()
    }
    if (startMeasure) focus()
    const s =
      zoom?.sheet ?? display ?? (field ? field.grid(96) : square ? startSheet(t, 96) : sheetAt(p))
    const ref = field && heat && !zoom ? squareStart(t, 0) : null
    const deviation = ref
      ? s.u.map((u, i) => {
          const v = Math.min(1, ref.map(u).distanceTo(s.x[i]) / scaleMax)
          return v < 0.5 ? cool.clone().lerp(warm, 2 * v) : warm.clone().lerp(hot, 2 * v - 1)
        })
      : null
    if (!cached || cached.n !== s.count) cached = bodyMotion(s, s)
    const { skin, n } = cached
    const vertices = [
      ...s.x.map((v, i) => v.clone().add(s.d[i])),
      ...s.x.map((v, i) => v.clone().sub(s.d[i])),
    ]
    if (geometry.getAttribute('position')?.count !== skin.length * 3) {
      geometry.dispose()
      for (const key of ['position', 'color'])
        geometry.setAttribute(key, new Float32BufferAttribute(skin.length * 9, 3))
    }
    const positions = geometry.getAttribute('position'),
      colors = geometry.getAttribute('color')
    let j = 0
    for (const [k, tri] of skin.entries()) {
      const c = k >= 2 * s.faces.length ? rim : tri[0] < n ? front : reverse
      for (const id of tri) {
        const v = vertices[id]
        positions.setXYZ(j, v.x, v.y, v.z)
        const tint = deviation?.[id % n] ?? c
        colors.setXYZ(j++, tint.r, tint.g, tint.b)
      }
    }
    positions.needsUpdate = colors.needsUpdate = true
    const prev = active
    active = p
    if (follow) {
      if (prev.i !== p.i || prev.w !== p.w || prev.flip !== p.flip) focus()
      else {
        const shift = p.map(new Vector3()).sub(controls.target)
        camera.position.add(shift)
        controls.target.add(shift)
        controls.update()
      }
    }
    draw()
  }
  function dispose() {
    observer.disconnect()
    controls.removeEventListener('change', draw)
    controls.dispose()
    geometry.dispose()
    dimension.geometry.dispose()
    dimension.material.dispose()
    dot.dispose()
    for (const pin of pins) pin.material.dispose()
    ruler.material.dispose()
    ruler.geometry.dispose()
    material.dispose()
    renderer.dispose()
    canvas.remove()
  }
  return { paint, focus, reset, dispose }
}
