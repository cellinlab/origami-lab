import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { headroom } from './cycle.ts'
import { tools, pieces, type Neck, type Pose } from './beak.ts'

const colors = {
  base: 0xe1e5e0,
  grey: 0x81979c,
  ink: 0x2c3c42,
  teal: 0x117c75,
  steel: 0xa0b4bd,
  gold: 0xf99a24,
}
export const views = ['颈部', '喙尖', '俯视', '侧视', '试台']
export function drawBeak(
  el: HTMLCanvasElement,
  sheet: Neck,
  plan: ReturnType<typeof tools>,
  initial: Pose,
) {
  const renderer = new T.WebGLRenderer({ canvas: el, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const scene = new T.Scene()
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 1500)
  cam.up.set(0, 0, 1)
  const orbit = new OrbitControls(cam, el)
  orbit.minZoom = 0.3
  orbit.maxZoom = 30
  const sun = new T.DirectionalLight(0xfffbeb, 2.45)
  sun.position.set(-150, -180, 280)
  const rim = new T.DirectionalLight(0xeeffff, 1.15)
  rim.position.set(60, 50, 20)
  const fill = new T.HemisphereLight(0xfbfbfc, 0xfff8e7, 1.65)
  fill.position.set(0, 0, 1)
  scene.add(sun, rim, fill)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, {
    left: -95,
    right: 95,
    top: 100,
    bottom: -100,
    near: 1,
    far: 600,
  })
  sun.shadow.normalBias = 0.08
  const list = pieces(initial).map((p) => {
    const geo = p.size
      ? new RoundedBoxGeometry(p.size.x, p.size.y, p.size.z, 2, 0.42)
      : p.a.equals(p.b)
        ? new T.SphereGeometry(p.r, 36, 24)
        : new T.CylinderGeometry(p.r, p.r, 1, 36)
    const item = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        color: colors[p.tone],
        metalness: p.tone === 'steel' ? 0.58 : 0.1,
        roughness: 0.5,
      }),
    )
    item.castShadow = p.id !== 'plate'
    item.receiveShadow = true
    scene.add(item)
    return item
  })
  const geometry = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(sheet.start.count * 3), 3)
  geometry.setAttribute('position', pos)
  geometry.setIndex(sheet.start.faces)
  const rgb = new Float32Array(pos.array.length)
  const front = new T.Color(0xe45534),
    back = new T.Color(0xffc8a0)
  for (let i = 0; i < pos.count; i++) (i < pos.count / 2 ? front : back).toArray(rgb, 3 * i)
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
  const paper = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true, roughness: 0.86 }),
  )
  paper.position.z = headroom
  paper.frustumCulled = false
  paper.castShadow = true
  scene.add(paper)
  const vertical = new T.Vector3(0, 1, 0)
  let mode = 0,
    last = -1
  const render = () => renderer.render(scene, cam)
  function update(q: Pose) {
    if (q.k !== last) {
      const i = Math.floor(q.k),
        t = q.k - i
      const a = plan.mesh(i)
      if (!t) pos.array.set(a)
      else {
        const b = plan.mesh(i + 1)
        for (let j = 0; j < a.length; j++) pos.array[j] = a[j] + (b[j] - a[j]) * t
      }
      pos.needsUpdate = true
      geometry.computeVertexNormals()
      last = q.k
    }
    pieces(q).forEach((p, j) => {
      const item = list[j]
      item.position.lerpVectors(p.a, p.b, 0.5)
      if (!p.size && !p.a.equals(p.b)) {
        const d = p.b.clone().sub(p.a)
        item.quaternion.setFromUnitVectors(vertical, d.clone().normalize())
        item.scale.y = d.length()
      }
    })
    render()
  }
  function resize() {
    const w = el.clientWidth,
      h = el.clientHeight
    if (!w || !h) return
    const [x, y] = [
      [88, 81],
      [34, 37],
      [86, 89],
      [88, 65],
      [223, 232],
    ][mode]
    const scale = Math.max(x / w, y / h) / 2
    Object.assign(cam, { left: -w * scale, right: w * scale, top: h * scale, bottom: -h * scale })
    cam.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    render()
  }
  function view(v: number) {
    mode = v
    const [x, y, z] = [
      [-8, -9, 21],
      [11, 1, 26],
      [-6, -6, 23],
      [-7, -10, 20],
      [0, 8, 10],
    ][v]
    orbit.target.set(x, y, z)
    cam.position
      .fromArray(
        [
          [195, -315, 205],
          [-150, 177, 120],
          [0, -0.001, 360],
          [-230, 317, 5],
          [202, -294, 268],
        ][v],
      )
      .add(orbit.target)
    cam.zoom = 1
    orbit.update()
    resize()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(el)
  orbit.addEventListener('change', render)
  update(initial)
  view(0)
  return {
    update,
    view,
    dispose() {
      observer.disconnect()
      orbit.dispose()
      for (const m of [...list, paper]) {
        m.geometry.dispose()
        m.material.dispose()
      }
      sun.shadow.dispose()
      renderer.dispose()
    },
  }
}
