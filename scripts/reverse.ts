import { checkContact } from './reverseContact.ts'
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { actions, gates, stops, supports } from '../src/line/reverse.ts'
import model from '../src/line/reverse.json' with { type: 'json' }
import { lineSheet } from './lineSheet.ts'
import { reverseSheet } from './reverseSheet.ts'
import { sweep } from './turnSweep.ts'
import { turnaround, turnParts } from '../src/line/turnover.ts'
import { dockIndex, reversePlan } from '../src/line/reverse.ts'
const dir = '.work/reverse',
  sheet = lineSheet(),
  path = reverseSheet(sheet)
const plan = reversePlan(turnaround(sheet), path)
const all = plan.all.slice(dockIndex)
const moving = all.map(turnParts)
const grid = createHash('sha256')
  .update(readFileSync(dir + '/pick.grid'))
  .digest('hex')
if (grid !== model.grid) throw Error('wrong reverse grid')

console.log('probe', path.pose(20), 'initial', path.pose(0))
const { checked } = sweep(dir, dir + '/pick.grid', { start: 0, all }, moving, true)
const { track, ...contact } = checkContact(path)
console.log(contact)

writeFileSync(
  dir + '/motion.json',
  JSON.stringify({
    start: dockIndex,
    grid,
    checked,
    contact,
    nodes: all.map(({ drive, ...q }) => {
      const { k, y, z, ballY, ballZ } = drive
      return { ...q, drive: { k, y, z, ballY, ballZ } }
    }),
    track,
    landmarks: stops
      .slice(16)
      .map((t, i) => ({ index: plan.locate(t).index, action: actions[i + 16][0] })),
    guards: gates
      .filter((g) => g.at >= 16)
      .map((g) => ({ index: plan.locate(stops[g.at]).index, fault: g.fault, hold: g.hold })),
    supports: all.map((_, j) => supports(j + dockIndex)),
  }),
)
writeFileSync(dir + '/layout.json', JSON.stringify([4, 30, 33].map((i) => moving[i])))
