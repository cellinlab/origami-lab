// Check both transfers in the frame of the current sheet. The first sheet
// stays in the far nest throughout the second cycle.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { execFileSync, spawnSync } from 'node:child_process'
import { unpackForm } from '../src/line/preformSheet.ts'
import { indices } from '../src/line/skins.ts'
import { decodeGather } from '../src/line/gather.ts'
import { checkBridge, handPair } from '../src/line/bridgeCheck.ts'
import { takeRig } from '../src/line/take.ts'
import { sequence, takeEnd } from '../src/line/preform.ts'
import { crossing } from '../src/line/check.ts'
import { type Part, machine } from '../src/line/machine.ts'
import { path, d, gatherEnd } from '../src/line/cycle.ts'
import { nipRig } from '../src/line/nip.ts'
import { drawRig } from '../src/line/draw.ts'
import { delivered } from '../src/line/output.ts'
import { initial, logCSV, virtualInput, advanceRun } from '../src/line/controller.ts'
import { feedCheck } from '../src/line/feederCheck.ts'
import {
  batchCourse,
  batchFrame,
  deposit,
  seats,
  storage,
  withoutOldRails,
  batchDuration,
  stride,
} from '../src/line/batch.ts'
const bytes = (id: string) =>
  Uint8Array.from(gunzipSync(readFileSync('public/physics/' + id + '.bin'))).buffer
const sheet = unpackForm(bytes('preform'), bytes('reverse'), bytes('curl'))
const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
const { drive, poses, summary } = checkBridge(sheet, spline)
const prefix = '.work/line/C14'
mkdirSync('.work/line', { recursive: true })
const skin = sheet.skin(sheet.last)
const grid = prefix + '.grid'
writeFileSync(
  grid,
  Buffer.concat([
    Buffer.from(new Uint32Array([101250, 202496, 0]).buffer),
    Buffer.from(indices().all.array.buffer),
    Buffer.from(skin.buffer, skin.byteOffset, skin.byteLength),
  ]),
)
const fixed = poses[takeEnd].world.concat(nipRig(), drawRig())
const exe = prefix + '-check'
execFileSync('c++', ['-O3', '-std=c++20', 'physics/line/turnover.cpp', '-o', exe])
const lo = [Infinity, Infinity, Infinity],
  hi = lo.map((x) => -x)
skin.forEach((x, i) => {
  const axis = i % 3
  const v = axis === 1 ? x : -x
  lo[axis] = Math.min(lo[axis], v)
  hi[axis] = Math.max(hi[axis], v)
})
const box = (origin: number[]): Part => ({
  id: 'sheet',
  group: 'stock',
  center: origin.map((v, i) => v + (lo[i] + hi[i]) / 2) as Part['center'],
  size: hi.map((x, i) => x - lo[i]) as Part['size'],
  paint: 'light',
  shape: 'box',
})
const kept = box([d.pitch, seats[0], 124])
const near = box([d.pitch, seats[1], 124])
const separation = seats[1] - seats[0] - (hi[1] - lo[1])
if (separation < 20) throw Error('seat spacing')
console.log('sheet', lo, hi, 'separation', separation)
let pairs = 0
function clear(a: Part, r: Part, b = a, s = r) {
  if (a.id !== b.id || r.id !== s.id) throw Error('changed geometry')
  if (crossing(a, r, b, s))
    throw Error('interference ' + [a.id, r.id, a.center, r.center, b.center, s.center])
  pairs++
}
const rack = storage(0)
if (Math.min(...rack.map((p) => p.center[0] - p.size[0] / 2)) <= summary.radius)
  throw Error('B radius')
for (const pick of [1, 2] as const) console.log('second pick', feedCheck(spline, pick, 5, 1))
const rest = withoutOldRails(takeRig(drive, sequence[0]))
const absent = [...rack, ...rest]
function outside(a: Part[], b: Part[], items: Part[]) {
  for (const p of items) a.forEach((v, k) => clear(p, v, p, b[k]))
}
const at = (i: number) =>
  poses[i].world.concat(withoutOldRails(takeRig(drive, i <= takeEnd ? sequence[i] : sequence[0])))
let prev = at(0)
for (let i = 1; i < poses.length; i++) {
  const next = at(i)
  outside(prev, next, [...rack, kept, near])
  prev = next
}
let old = machine(path[0])
for (const step of [...path.slice(0, gatherEnd + 1), batchFrame(stride)]) {
  const now = machine(step)
  outside(old, now, [...absent, kept, near])
  old = now
}
console.log('parked pairs', pairs)
const layouts = []
for (const lane of [0, 1] as const) {
  const rows = Array.from({ length: delivered + 1 }, (_, i) => {
    const { take, y, paper, action, rise, extension } = deposit(lane, i)
    const fingers = withoutOldRails(takeRig(drive, take)),
      nest = storage(lane, i)
    for (const p of fingers.filter((p) => p.id.startsWith('take-truck'))) {
      if (p.center[1] - 19 < -815 || p.center[1] + 19 > -69) throw Error('truck beyond rail')
    }
    return { i, y, paper, action, rise, extension, fingers, nest }
  })
  layouts.push(rows)
  const bodies = (i: number) => rows[i].fingers.concat(rows[i].nest, fixed)
  for (let i = 1; i <= delivered; i++) {
    const a = bodies(i - 1),
      b = bodies(i)
    for (let j = 0; j < a.length - fixed.length; j++) {
      const p = a[j]
      if (lane && !p.id.endsWith('-seat0')) clear(p, kept, b[j])
      for (let k = j + 1; k < a.length; k++) {
        const r = a[k]
        if (handPair(p, r, b[j], b[k], d.pitch)) continue
        if (p.id.startsWith('out-pin') && r.id === p.id.replace('pin', 'pad')) continue
        clear(p, r, b[j], b[k])
      }
    }
    if (lane) clear(box(rows[i - 1].paper), kept, box(rows[i].paper))
  }
  function sweep(mode: string, bad = false) {
    const data = [[rows.length, bodies(0).length, 0].join(' ')]
    rows.forEach(({ i, paper: [x, y, z] }) => {
      data.push([510, z, 1].join(' '))
      for (const p of bodies(i)) {
        const [cx, cy, cz] = p.center
        data.push(
          [p.id, 0, cx - x, cy - y, cz - (bad && p.id === 'take-cross' ? 5 : 0), ...p.size].join(
            ' ',
          ),
        )
      }
    })
    const r = spawnSync(exe, [grid, mode], { input: data.join('\n') + '\n', encoding: 'utf8' })
    if (bad ? r.status !== 1 || !r.stderr.includes('unresolved take-cross') : r.status !== 0)
      throw Error('C14 ' + r.stderr)
    console.log(lane, mode, r.stdout.trim() || r.stderr.trim())
  }
  sweep('output')
  sweep('output-f32')
  sweep('output', true)
}
console.log('pairs', pairs)
writeFileSync(prefix + '-layout.json', JSON.stringify({ seats, batchDuration, layouts }))
const course = batchCourse()
const run = advanceRun(initial(), 1e7, virtualInput('', course), course)
if (run.phase !== 'done') throw Error('incomplete')
writeFileSync(prefix + '-cycle.csv', logCSV(run, course))
const faults = ['input,stop,reason']
for (const g of course.gates) {
  const fail = advanceRun(initial(), 1e7, virtualInput(g.id, course), course)
  if (fail.phase !== 'tripped' || fail.pos !== g.at || fail.log.at(-1)?.id !== g.id)
    throw Error('missed ' + g.id)
  faults.push([g.id, g.at, g.fault].join(','))
}
writeFileSync(prefix + '-faults.csv', faults.join('\n') + '\n')
console.log('batch', run.pos, run.log.length)
