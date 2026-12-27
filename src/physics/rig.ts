import {
  AmbientLight,
  BufferGeometry,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

export function rig(host: HTMLElement) {
  const scene = new Scene(),
    camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '带厚度的纸片，拖动旋转、滚轮缩放')
  host.append(canvas)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.4
  controls.maxZoom = 100
  controls.enablePan = false
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    flatShading: true,
  })
  const mesh = new Mesh(new BufferGeometry(), material)
  mesh.frustumCulled = false
  const main = new DirectionalLight(0xfffcf4, 2.1),
    fill = new DirectionalLight(0xfffbf3, 1.5)
  main.position.set(70, -30, 120)
  fill.position.set(-88, 40, -110)
  scene.add(mesh, main, fill, new AmbientLight(0xffffff, 1.65))
  const draw = () => renderer.render(scene, camera)
  controls.addEventListener('change', draw)
  let extent = 1,
    lastWidth = 0,
    lastHeight = 0
  function size() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!(w * h)) return
    const s = extent / Math.min(w, h)
    Object.assign(camera, { left: -w * s, right: w * s, top: h * s, bottom: -h * s })
    camera.updateProjectionMatrix()
    // The canvas fills its parent via CSS even before the drawing buffer is sized.
    if (lastWidth !== w || lastHeight !== h) {
      renderer.setSize(w, h, false)
      lastWidth = w
      lastHeight = h
    }
    draw()
  }
  const observer = new ResizeObserver(size)
  observer.observe(host)
  const center = new Vector3()
  function recenter() {
    const next = center
    camera.position.add(next).sub(controls.target)
    controls.target.copy(next)
    controls.update()
  }
  return {
    mesh,
    camera,
    scene,
    controls,
    center,
    draw,
    recenter,
    fit(scale: number) {
      extent = scale
      size()
    },
    dispose() {
      controls.removeEventListener('change', draw)
      observer.disconnect()
      controls.dispose()
      mesh.geometry.dispose()
      material.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
