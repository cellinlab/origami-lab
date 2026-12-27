import { loadFlow, loadSpace, loadSpaceSlip } from './readReform.ts'
import { spaceMesh, spaced } from '../../src/physics/space.ts'
import { director } from '../../src/physics/spineMesh.ts'
import { assembly } from '../../src/physics/sequence.ts'
import { openStep } from '../../src/physics/tuckMesh.ts'
import { station, classify, targets } from '../../src/physics/warpLayers.ts'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { history, sourceAt } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
const dir = '.work/sequence/balance/'
mkdirSync(dir, { recursive: true })
if (!process.argv.includes('--slip')) {
  const at = assembly(openStep, 0.12).at
  const xyz = (x: number, y: number) => director({ x, y, z: 0 }, undefined, at).point
  const mesh = spaceMesh(loadSpace()),
    data = station(mesh, true)
  const a: ReturnType<typeof xyz>[] = []
  for (const ray of data) for (const h of ray.hits) a.push(xyz(h.source.x, h.source.y))
  writeFileSync(dir + 'rays.bin', new Float64Array(a.flat()))
  const arr = new Float64Array(
    Uint8Array.from(readFileSync('.work/sequence/space/adaptive0.2_60.dat')).buffer,
  )
  const local: number[] = []
  for (let i = 0; i < arr.length; i += 7) {
    let x = arr[i],
      y = arr[i + 1]
    let eps = 1e-6
    for (const [a, b] of [
      [eps, 0],
      [-eps, 0],
      [0, eps],
      [0, -eps],
    ])
      local.push(...xyz(x + a, y + b))
  }
  writeFileSync(dir + 'local.bin', new Float64Array(local))
} else {
  const f = spaced(loadFlow(), Uint8Array.from(readFileSync(dir + 'balance.bin')).buffer)
  const slip = loadSpaceSlip().frame(60)
  const mesh = spaceMesh(f)
  const rows = []
  for (const alt of [false, true]) {
    const rays = station(mesh, true, 0, alt)
    for (const t of [null, ...trials]) {
      const s = history(t ?? trials[0], f)[468],
        m = classify(rays, { ...s, interply: slip }, !!t)
      if (m.some((v) => !v.valid)) throw Error('wrong layout')
      for (const ray of rays)
        for (const [i, h] of ray.hits.entries()) {
          let p = sourceAt(s, h.source, !!t)
          let j = Math.abs(Number(targets[1][i >> 1]) - 4.5) - 0.5
          let y = (Number(targets[1][i >> 1]) > 4 ? 1 : -1) * p.y
          let q = slip.label({ ...p, y })
          let a = (j * Math.PI) / 16,
            b = ((j + 1) * Math.PI) / 16
          let limit = Math.min(
            q.y * Math.cos(a) - q.x * Math.sin(a),
            q.x * Math.sin(b) - q.y * Math.cos(b),
          )
          if (limit < 0.1) {
            rows.push([p.x, y, j])
          }
        }
    }
  }

  writeFileSync(dir + 'terminal.json', JSON.stringify(rows))
}
