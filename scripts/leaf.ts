import { mkdirSync, writeFileSync } from 'node:fs'
import { bearing, program, crests, foldStation, rig, leafAt, grips } from '../src/line/leaf.ts'
import { leafLoad, holdingThreshold } from '../src/line/leafLoad.ts'
import { validateLeaf } from '../src/line/leafCheck.ts'
const save = (name: string, value: unknown) =>
  writeFileSync('.work/line/' + name, typeof value === 'string' ? value : JSON.stringify(value))
export function exportLeaf() {
  mkdirSync('.work/line', { recursive: true })
  const results = validateLeaf()
  const positions = [0, crests[0] - 1, crests[0], crests[2] - 1, crests[2]]
  save(
    'A03-layout.json',
    positions.map((index) => ({ index, parts: rig(program[index]) })),
  )
  save('A03-cycle.json', { program, foldStation, grips, crests })
  const trace = [
    'node,action,required,headX,headZ,centreZ,yaw_rad,fixedY,fixedZ,fixedRoll_rad,movingY,movingZ,movingRoll_rad,tray,cup,leaves',
  ]
  const axes = (q: (typeof program)[number], side: number) => {
    const p = bearing(q, side)
    return [p.y, p.z, p.angle]
  }
  program.forEach((q, k) =>
    trace.push(
      [
        k,
        q.action,
        q.gate,
        q.hx,
        q.hz,
        q.z,
        q.yaw,
        ...axes(q, -1),
        ...axes(q, 1),
        +q.tray,
        +q.cup,
        +q.leaves,
      ].join(','),
    ),
  )
  save('A03-travel.csv', trace.join('\n') + '\n')
  const loads = [
    'fold,degrees,couple_mNm,fixed_min_kPa,moving_min_kPa,fixed_margin_mN,moving_margin_mN',
  ]
  let needed = 0,
    weak = 0
  crests.forEach((time, i) => {
    for (let k = 0; k <= 180; k++) {
      const q = leafAt(time - 2 + k / 90)
      for (const moment of [-1, 1]) {
        const [a, b] = leafLoad(q, moment)
        needed = Math.max(needed, a.minPressure, b.minPressure)
        if (Math.min(a.reserve, b.reserve) < 0) weak++
        loads.push([i + 2, k, moment, a.minPressure, b.minPressure, a.reserve, b.reserve].join(','))
      }
    }
  })
  save('A03-loads.csv', loads.join('\n') + '\n')
  save('A03-report.json', { results, needed, weak, allAngles: holdingThreshold() })
  console.log({ results, needed, weak, allAngles: holdingThreshold() })
}
