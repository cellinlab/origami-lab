import { Box3, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Lesson } from './lesson.ts'
import { makePaper } from './paper.ts'

export const views = ['自由视角', '正视图', '俯视图', '侧视图', '背视图']
export function makeScene(lesson: Lesson, canvas: HTMLCanvasElement, onOrbit: () => void) {
  const { simulate, recommended } = lesson
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 850)
  const scene = new Scene(),
    paper = makePaper(lesson)
  scene.add(paper.mesh)
  camera.position.set(0, 0, 425)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.45
  controls.maxZoom = 5
  controls.rotateSpeed = 0.78
  controls.zoomSpeed = 0.85
  controls.zoomToCursor = false
  let auto = true,
    updating = false,
    t = lesson.steps.length,
    points = simulate(t),
    width = 0,
    height = 0
  const lastEye = new Vector3()
  let request = 0,
    heat = false
  function render() {
    if (!width || !height || updating) return
    const eye = camera.position.clone().normalize()
    paper.update(points, t, eye, heat)
    renderer.render(scene, camera)
  }
  function layout() {
    if (!width || !height) return
    updating = true
    const rec = auto ? recommended(t) : camera.position.clone().normalize()
    // Fit the actual projected bounds. Orthographic zoom stays under user control.
    const right = new Vector3().crossVectors(camera.up, rec).normalize()
    const up = new Vector3().crossVectors(rec, right)
    const bounds = new Box3().setFromPoints(
      points.map((p) => new Vector3(p.dot(right), p.dot(up), p.dot(rec))),
    )
    const size = bounds.getSize(new Vector3()),
      center = bounds.getCenter(new Vector3())
    const focus = right
      .multiplyScalar(center.x)
      .addScaledVector(up, center.y)
      .addScaledVector(rec, center.z)
    const mobile = width < 640
    const fitWidth = width * 0.8,
      fitHeight = height * (mobile ? 0.63 : 0.72)
    let unit = Math.max(
      size.x / fitWidth,
      size.y / fitHeight,
      lesson.minFrame(t) / Math.min(fitWidth, fitHeight),
    )
    const detail = lesson.detail?.(t)
    if (detail) {
      focus.lerp(points[detail.vertex], detail.weight)
      const target = detail.width / Math.min(fitWidth, fitHeight)
      unit += (target - unit) * detail.weight
    }
    paper.mesh.position.copy(focus).negate()
    camera.left = (-unit * width) / 2
    camera.right = -camera.left
    camera.top = unit * height * (mobile ? 0.52 : 0.48)
    camera.bottom = camera.top - unit * height
    camera.updateProjectionMatrix()
    if (auto) camera.position.copy(rec).multiplyScalar(425)
    controls.update()
    lastEye.copy(camera.position).normalize()
    updating = false
    render()
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(width, height, false)
    layout()
  }
  function changed() {
    if (updating) return
    if (camera.position.clone().normalize().distanceTo(lastEye) > 1e-4) {
      auto = false
      onOrbit()
    }
    cancelAnimationFrame(request)
    request = requestAnimationFrame(layout)
  }
  controls.addEventListener('change', changed)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  return {
    frame(step: number, field = false) {
      heat = field
      t = step
      points = simulate(t)
      layout()
    },
    zoom(mult: number) {
      camera.zoom = Math.max(0.45, Math.min(5, camera.zoom * mult))
      camera.updateProjectionMatrix()
      render()
    },
    view(index: number) {
      auto = !index
      if (index)
        camera.position
          .fromArray(
            (
              [
                [0, 0, 1],
                [0, 1, 0.025],
                [1, 0, 0.025],
                [0, 0, -1],
              ] as const
            )[index - 1],
          )
          .normalize()
          .multiplyScalar(425)
      camera.zoom = 1
      layout()
    },
    dispose() {
      observer.disconnect()
      cancelAnimationFrame(request)
      controls.dispose()
      paper.dispose()
      renderer.dispose()
    },
  }
}
