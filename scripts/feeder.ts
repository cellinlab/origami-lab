import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { decodeGather } from '../src/line/gather.ts'
import { feedCheck } from '../src/line/feederCheck.ts'
import { feedRig, feeder, feedEnd, weighAt, withFeeder, magazine } from '../src/line/feeder.ts'
import { rig } from '../src/line/leaf.ts'
import { commissioning, initial, virtualInput, advanceRun, logCSV } from '../src/line/controller.ts'
const dir = '.work/line'
mkdirSync(dir, { recursive: true })
function save(name: string, data: string) {
  writeFileSync(dir + '/A01-' + name, data)
}
const sp = decodeGather(new Uint8Array(readFileSync('public/physics/square.bin')).buffer)
const runs = []
for (const plies of [1, 2] as const) {
  const course = withFeeder(commissioning, plies)
  const s = advanceRun(initial(), 1e6, virtualInput('', course), course)
  assert.equal(s.phase, plies === 1 ? 'done' : 'tripped')
  assert.equal(s.pos, plies === 1 ? course.times.length - 1 : weighAt)
  runs.push(feedCheck(sp, plies))
  save(plies === 1 ? 'cycle.csv' : 'double.csv', logCSV(s, course))
}
const course = withFeeder(commissioning)
save(
  'missing.csv',
  [
    'input,expected,stop,fault',
    ...course.gates.map((g, i) => {
      const stop = advanceRun(initial(), 1e6, virtualInput(g.id, course), course)
      assert.equal(stop.phase, 'tripped')
      assert.equal(stop.pos, g.at)
      assert.equal(stop.log.length, i + 1)
      return [g.id, g.at, stop.pos, g.fault].join(',')
    }),
  ].join('\n') + '\n',
)
save(
  'travel.csv',
  [
    'node,action,shuttle_x,cup_z,fork_mm,cup_hold,tray_hold,paper_x,paper_mid_z,head_local_x,head_y,jaw_mm',
    ...feeder.map(({ arm, head, fork, action }, i) =>
      [
        i,
        action,
        arm.hx,
        arm.hz,
        fork,
        +arm.cup,
        +arm.tray,
        arm.x,
        arm.z,
        head.x,
        head.y,
        head.jaw,
      ].join(','),
    ),
  ].join('\n') + '\n',
)
save(
  'layout.json',
  JSON.stringify(
    {
      magazine,
      runs,
      poses: [0, weighAt, feedEnd].map((i) => {
        const n = feeder[i]
        return { i, parts: feedRig(n.fork), arm: rig(n.arm) }
      }),
    },
    null,
    2,
  ),
)
console.log(runs, course.gates.length, 'isolated faults checked')
