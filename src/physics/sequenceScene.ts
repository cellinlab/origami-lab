import { Box3, BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three'
import { axialSign } from './wrap.ts'
import { rig } from './rig.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { position, pressing } from './sequence.ts'
import { support } from './feed.ts'

export function sequenceScene(host: HTMLDivElement) {
  const { mesh, draw, fit, recenter, center, camera, controls, dispose } = rig(host)
  mesh.scale.x = axialSign
  const { first, second, columns } = sequenceMesh()
  const box = new Box3()
  const front = new Color(0x177c75),
    back = new Color(0x97d2c1),
    edge = new Color(0xcb5637),
    load = new Color(0xf1a638)
  const g = new BufferGeometry()
  mesh.geometry.dispose()
  mesh.geometry = g
  g.setIndex(first.faces)
  const pos = new Float32BufferAttribute(new Float32Array(first.count * 3), 3)
  const ink = new Float32BufferAttribute(new Float32Array(first.count * 3), 3)
  g.setAttribute('position', pos)
  g.setAttribute('color', ink)
  function reset(side: boolean) {
    camera.zoom = 1
    const d = side ? new Vector3(1, 0.012, 0.045) : new Vector3(-0.5, -0.75, 1)
    camera.position.copy(controls.target).addScaledVector(d.normalize(), 300)
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  function update(k: number) {
    const state = position(k)
    const trial = state.assembly ? first : second
    pos.array.set(trial.frame(state.step))
    pos.needsUpdate = true
    const span = state.assembly ? 0 : pressing(state.step).scale * support
    for (let i = 0; i < trial.count; i++) {
      const j = Math.abs((i % columns) - (columns - 1) / 2)
      const band = Math.floor(j / 16) % 2 === 0 && j < 128
      const active = !state.assembly && Math.abs(second.positions[i].b) <= span
      const color = band ? edge : active ? load : i < trial.count / 2 ? front : back
      color.toArray(ink.array, 3 * i)
    }
    ink.needsUpdate = true
    box.setFromArray(pos.array).getCenter(center).multiply(mesh.scale)
    recenter()
    fit(box.getSize(new Vector3()).length() * 0.54)
  }
  reset(false)
  return { update, reset, dispose }
}
