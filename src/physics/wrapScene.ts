import { Box3, BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'
import { axialSign } from './wrap.ts'
import { rig } from './rig.ts'
import { cases, display, ticks } from './wrapMesh.ts'

export function wrapScene(host: HTMLElement) {
  const { mesh, camera, controls, center, draw, recenter, fit, dispose } = rig(host)
  let index = -1,
    grid: ReturnType<typeof display>,
    k = 0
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
    mesh.scale.x = cases[index].step === 17 ? axialSign : 1
    box.getCenter(center).multiply(mesh.scale)
    const extent = box.getSize(new Vector3()).length() * 0.57
    recenter()
    if (fresh) reset('front')
    fit(extent)
  }
  return {
    reset,
    update,
    dispose,
  }
}
