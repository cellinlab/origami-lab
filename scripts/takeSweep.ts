import { takeRig, carried } from '../src/line/take.ts'
import { type checkBridge } from '../src/line/bridgeCheck.ts'
import { takeStart, takeEnd, station } from '../src/line/preform.ts'
import { d } from '../src/line/cycle.ts'

// Express every body in the moving paper frame. The former B turntable
// is fixed in space in this pass, and does not translate with the sheet.
export function takePlan({ poses, drive }: ReturnType<typeof checkBridge>) {
  const steps = poses.slice(takeStart, takeEnd + 2)
  const bodies = steps.map(({ world, q }) => world.concat(takeRig(drive, q)))
  return (
    [
      [steps.length, bodies[0].length, 0].join(' '),
      ...steps.map(({ q }, i) => {
        const [x, y, z] = q.takeHold ? carried(q) : [d.pitch, 0, station.land]
        return [
          [510, z, 1].join(' '),
          ...bodies[i].map((p) => {
            const [cx, cy, cz] = p.center
            return [p.id, 0, cx - x, cy - y, cz, ...p.size].join(' ')
          }),
        ].join('\n')
      }),
    ].join('\n') + '\n'
  )
}
