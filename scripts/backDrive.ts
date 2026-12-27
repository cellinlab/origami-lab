import { writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { reverseSheet } from './reverseSheet.ts'
import { lipOffset, type ReversePath } from '../src/line/reversePath.ts'
import { rig } from '../src/line/turnover.ts'

// Height relative to the locked shaft. The carriage datum differs between
// the standalone bench and the full line.
export function backDrive(path: ReversePath) {
  const origin = path.pose(0).tip.z
  const knots = Array.from({ length: path.count + 1 }, (_, k) => {
    const p = path.pose(k)
    return [p.upper.y, p.upper.z - rig.landZ - lipOffset, p.tip.z - origin]
  })
  const { ball } = path.pose(path.count)
  return { knots, ball: [ball.y, ball.z - rig.landZ] }
}
if (import.meta.main)
  writeFileSync(
    'src/line/back.json',
    JSON.stringify(backDrive(reverseSheet(lineSheet())), null, 2) + '\n',
  )
