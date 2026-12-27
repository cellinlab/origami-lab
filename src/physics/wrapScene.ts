import {
  AmbientLight,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { cases, display, ticks } from './wrapMesh.ts'

export function wrapScene(host: HTMLElement) {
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
  let index = -1,
    grid: ReturnType<typeof display>,
    k = 0,
    extent = 1
  function size() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!(w * h)) return
    const s = extent / Math.min(w, h)
    Object.assign(camera, { left: -w * s, right: w * s, top: h * s, bottom: -h * s })
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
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
  function reset(mode: 'front' | 'side') {
    const neck = cases[index].step === 17
    camera.zoom = 1
    camera.up.set(0, neck ? 1 : -1, 0)
    const direction =
      mode === 'side' ? new Vector3(1, 0.02, 0.04) : new Vector3(neck ? -0.42 : 0.35, -0.38, 1)
    camera.position.copy(controls.target).addScaledVector(direction.normalize(), 360)
    camera.updateProjectionMatrix()
    recenter()
    draw()
  }
  function update(i: number, frame: number) {
    const fresh = index !== i
    if (fresh) {
      index = i
      grid = display(index)
      mesh.geometry.dispose()
      mesh.geometry = new BufferGeometry()
      mesh.geometry.setIndex(grid.faces)
      const color = new Float32Array(3 * grid.points.length)
      const { trial } = cases[i]
      grid.points.forEach(({ b, z }, j) => {
        const tint = Math.abs(b) <= trial.width / 2
        const c = new Color(
          tint ? (j < grid.half ? 0xe96436 : 0xf9b177) : j < grid.half ? 0x157c75 : 0x95c5b7,
        )
        c.multiplyScalar(z < 0 ? 0.83 : 1).toArray(color, j * 3)
      })
      mesh.geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
      mesh.geometry.setAttribute(
        'position',
        new Float32BufferAttribute(new Float32Array(color.length), 3),
      )
    } else if (k === frame) return
    k = frame
    const pos = mesh.geometry.getAttribute('position')
    const data = grid.frame(k)
    pos.array.set(data)
    pos.needsUpdate = true
    const box = new Box3().setFromArray(data)
    box.getCenter(center)
    extent = box.getSize(new Vector3()).length() * 0.57
    recenter()
    if (fresh) reset('front')
    size()
  }
  return {
    reset,
    update,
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
