import { mkdirSync, writeFileSync } from 'node:fs'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { history, sourceAt } from '../../src/physics/warp.ts'
import { station } from '../../src/physics/warpLayers.ts'
import { stack } from '../../src/physics/shearStack.ts'
import { chart } from '../../src/physics/laminate.ts'
import { trials, h } from '../../src/physics/warpLaw.ts'
import { loadSpace, loadFlow } from './readReform.ts'
import { spaceMesh } from '../../src/physics/space.ts'
const three = process.argv.includes('--laminate')
const layered = process.argv.includes('--stack')
const wide = layered || three || process.argv.includes('--space')
const flow = wide ? loadSpace(three || layered) : loadFlow()
const mesh = wide ? spaceMesh(flow) : warpMesh(flow, true)
const dir = layered
  ? '.work/sequence/stack'
  : three
    ? '.work/sequence/laminate'
    : wide
      ? '.work/sequence/space'
      : '.work/sequence'
mkdirSync(dir, { recursive: true })
const stocks = trials.map((t) => history(t, flow, 'bow'))
for (const k of [0, 60]) {
  const rays = station(mesh, false, k)
  const stage = stocks[1][264 + k],
    layer = three ? chart(stage) : null
  const fine = layered ? stack(stage) : null
  const targets = rays.map((r) => {
    if (!r.regular || r.hits.length !== 16) throw Error('ambiguous section')
    if (fine)
      return r.hits.map(({ source }) =>
        [0, Math.sign(source.z) * fine.mid].map((i) => {
          const p = sourceAt(stage, fine.relocate(source, i, true), false)
          return [p.x, Math.abs(p.y)]
        }),
      )
    if (layer)
      return r.hits.map(({ source }) =>
        [0, 1 / 3, 2 / 3].map((u) => {
          const p = sourceAt(
            stage,
            layer.relocate(source, Math.sign(source.z) * h * u, true),
            false,
          )
          return [p.x, Math.abs(p.y)]
        }),
      )
    return r.hits.map(({ source }) =>
      [null, ...stocks].map((s) => {
        const p = sourceAt((s ?? stocks[0])[264 + k], source, !!s)
        return [p.x, Math.abs(p.y)]
      }),
    )
  })
  writeFileSync(dir + '/seat' + k + '.json', JSON.stringify(targets))
}
