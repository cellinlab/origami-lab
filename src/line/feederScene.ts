import * as T from 'three'
import { feedRig, magazine as m, type Feed, type Pick } from './feeder.ts'
import type { Part } from './machine.ts'

export function feederScene(scene: T.Scene, create: (p: Part) => T.Mesh, plies: Pick) {
  const hardware = feedRig().map(create)
  const stock = new T.Mesh(
    new T.BoxGeometry(150, 150, m.thickness * (m.count - plies)),
    new T.MeshStandardMaterial({ color: 0xe3bd84 }),
  )
  const paper = new T.Mesh(
    new T.BoxGeometry(150, 150, m.thickness * plies),
    new T.MeshStandardMaterial({ color: 0xffdda1 }),
  )
  for (const obj of [stock, paper]) {
    obj.castShadow = obj.receiveShadow = true
    obj.rotation.z = Math.PI / 4
    scene.add(obj)
  }
  stock.position.set(m.x, 0, m.deck + (m.thickness * (m.count - plies)) / 2)
  function update(feed?: Feed, used = 0) {
    const picked = feed?.plies ?? (used ? plies : 1)
    const height = m.thickness * (m.count - used - picked)
    stock.scale.z = height / (m.thickness * (m.count - plies))
    stock.position.z = m.deck + height / 2
    paper.scale.z = picked / plies
    feedRig(feed?.fork).forEach(({ center }, i) => hardware[i].position.fromArray(center))
    paper.visible = !!feed
    if (feed) paper.position.set(feed.arm.x, 0, feed.arm.z)
  }
  function dispose() {
    for (const p of hardware) p.geometry.dispose()
    for (const obj of [paper, stock]) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
  }
  return { update, dispose }
}
