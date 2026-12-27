import { sweep } from './turnSweep.ts'
import { createHash } from 'node:crypto'
import { createReadStream, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { Vector3 as V } from 'three'
import { turnaround, turnParts, marks, rig } from '../src/line/turnover.ts'
import kami from '../src/physics/kami.json' with { type: 'json' }
import { lineSheet } from './lineSheet.ts'
import { dump } from '../physics/petal/grid.ts'
const dir = '.work/turn'
mkdirSync(dir, { recursive: true })
const sheet = lineSheet()
const mesh = existsSync('.work/petal/kami.grid')
  ? '.work/petal/kami.grid'
  : '.work/handoff/kami.grid'
if (!existsSync(mesh)) {
  mkdirSync('.work/handoff', { recursive: true })
  dump(sheet, mesh, 224)
}
const hash = createHash('sha256')
for await (const chunk of createReadStream(mesh)) hash.update(chunk)
if (hash.digest('hex') !== kami.gridHash) throw Error('old 72um grid')
const plan = turnaround(sheet),
  moving = plan.all.map(turnParts)
const { checked, radius } = sweep(dir, mesh, plan, moving)
// Each projected triangle has equal area in the square reference
// sheet. Its three vertices therefore carry equal shares of its mass.
const centers = sheet.at(1).grid(224).x
const centroid = new V()
for (let j = 0; j < 224; j++)
  for (let i = 0; i < 224; i++) {
    const a = j * 225 + i
    for (const k of [
      a,
      a + 1,
      a + 225,
      a + 226,
      ...((i + j) % 2 ? [a + 1, a + 225] : [a, a + 226]),
    ])
      centroid.add(centers[k])
  }
centroid.divideScalar(6 * 224 ** 2)
console.log('centroid', centroid.toArray())
writeFileSync(
  dir + '/motion.json',
  JSON.stringify({
    start: plan.start,
    rig,
    marks,
    nodes: plan.all,
    checked,
    radius,
    grid: kami.gridHash,
    centroid: centroid.toArray(),
  }),
)
writeFileSync(
  dir + '/layout.json',
  JSON.stringify([2, 134, 137].map((i) => moving[plan.start + i])),
)
