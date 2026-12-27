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
import { path, d } from '../src/line/cycle.ts'
import { nipRig } from '../src/line/nip.ts'
import { drawRig } from '../src/line/draw.ts'
import { output, outputAt, outputRig, delivered, slide, withOutput } from '../src/line/output.ts'
import { initial, logCSV, virtualInput, advanceRun } from '../src/line/controller.ts'
import { withFeeder } from '../src/line/feeder.ts'
const bytes = (id: string) =>
  Uint8Array.from(gunzipSync(readFileSync('public/physics/' + id + '.bin'))).buffer
const sheet = unpackForm(bytes('preform'), bytes('reverse'), bytes('curl'))
const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
const { drive, poses, summary } = checkBridge(sheet, spline)
const prefix = '.work/line/C13'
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
const posesOut = output.map((_, i) => {
  const { take, y, paper, gap, out, rise, extension } = outputAt(i)
  return {
    i,
    y,
    paper,
    gap,
    out,
    rise,
    extension,
    fingers: takeRig(drive, take),
    nest: outputRig(y, extension),
  }
})
if (
  JSON.stringify(posesOut[0].fingers) !== JSON.stringify(takeRig(drive, sequence[takeEnd])) ||
  JSON.stringify(posesOut.at(-1)!.fingers) !== JSON.stringify(takeRig(drive, sequence[0]))
)
  throw Error('unmatched C12 endpoint')
const parked = posesOut[0].nest
// A/B and the roller branch cannot reach X=210. The loading tray and
// C12 stay at the original side of Y=-175 until pickup.
const left = Math.min(...parked.map((p) => p.center[0] - p.size[0] / 2))
if (
  left <=
  Math.max(
    summary.radius,
    ...drawRig()
      .concat(nipRig())
      .map((p) => p.center[0] + p.size[0] / 2),
  )
)
  throw Error('B/C boundary')
let pairs = 0
function outside(a: Part[], b: Part[]) {
  for (const p of parked)
    for (const [j, item] of a.entries()) {
      if (item.id !== b[j].id || crossing(p, item, p, b[j])) throw Error([p.id, item.id].join(' '))
      pairs++
    }
}
let prior = poses[0].world.concat(takeRig(drive, sequence[0]))
for (let i = 1; i < poses.length; i++) {
  const next = poses[i].world.concat(
    i <= takeEnd ? takeRig(drive, sequence[i]) : posesOut.at(-1)!.fingers,
  )
  outside(prior, next)
  prior = next
}
let old = machine(path[0])
for (const step of path) {
  const active = machine(step)
  outside(old, active)
  old = active
}
const before = pairs
for (let i = 1; i <= delivered; i++) {
  const bodies = (k: number) => posesOut[k].fingers.concat(posesOut[k].nest, fixed)
  const a = bodies(i - 1),
    b = bodies(i)
  for (let j = 0; j < a.length - fixed.length; j++)
    for (let k = j + 1; k < a.length; k++) {
      const p = a[j],
        r = a[k]
      if (p.id !== b[j].id || r.id !== b[k].id) throw Error('C13 order')
      if (handPair(p, r, b[j], b[k], d.pitch)) continue
      if (p.id === 'out-screw' && r.id === 'out-nut') {
        for (const n of [r, b[k]])
          if (
            n.center[0] !== d.pitch ||
            n.center[2] !== 35 ||
            n.center[1] - 13 < -560 ||
            n.center[1] + 13 > -198
          )
            throw Error('nut')
        continue
      }
      if (p.id.startsWith('out-pin') && r.id === p.id.replace('pin', 'pad')) {
        for (const parts of [a, b])
          if (
            parts[j].center.some(
              (n, l) =>
                Math.abs(parts[k].center[l] - n - (l === 2 ? 2 + parts[j].size[2] / 2 : 0)) > 1e-9,
            )
          )
            throw Error('pin')
        continue
      }
      if (crossing(p, r, b[j], b[k])) throw Error('interference ' + [i, p.id, r.id])
      pairs++
    }
}
console.log('parked', before, 'moving', pairs - before)
const exe = prefix + '-check'
execFileSync('c++', ['-O3', '-std=c++20', 'physics/line/turnover.cpp', '-o', exe])
function sweep(mode: string, shift = 0, lower = 0) {
  const rows = [
    [posesOut.length, fixed.length + parked.length + posesOut[0].fingers.length, 0].join(' '),
  ]
  for (const {
    paper: [x, y, z],
    fingers,
    nest,
  } of posesOut) {
    rows.push([510, z, 1].join(' '))
    for (const p of fingers.concat(nest, fixed)) {
      const [cx, cy, cz] = p.center
      rows.push(
        [
          p.id,
          0,
          cx - x,
          cy - y,
          cz + (p.id === 'out-pad0x1' ? shift : p.id === 'take-cross' ? -lower : 0),
          ...p.size,
        ].join(' '),
      )
    }
  }
  const r = spawnSync(exe, [grid, mode], { input: rows.join('\n') + '\n', encoding: 'utf8' })
  if (shift || lower) {
    if (r.status !== 1 || !r.stderr.includes('unresolved ' + (shift ? 'out-pad0x1' : 'take-cross')))
      throw Error('missed negative control ' + r.stderr)
  } else if (r.status !== 0) throw Error(r.stderr)
  console.log(mode, r.stdout.trim() || r.stderr.trim())
}
sweep('output')
sweep('output-f32')
sweep('output', 1)
sweep('output', 0, 5)
writeFileSync(prefix + '-layout.json', JSON.stringify({ slide, poses: posesOut }))
if (process.argv.includes('--layout')) process.exit(0)
const course = withFeeder(withOutput())
const run = advanceRun(initial(), 1e6, virtualInput('', course), course)
if (run.phase !== 'done') throw Error('no delivery')
writeFileSync(prefix + '-cycle.csv', logCSV(run, course))
console.log('completed', run.pos, run.log.length)
const faults = ['input,stop,reason']
for (const g of course.gates) {
  const fail = advanceRun(initial(), 1e6, virtualInput(g.id, course), course)
  if (fail.phase !== 'tripped' || fail.pos !== g.at || fail.log.at(-1)?.id !== g.id)
    throw Error('missed stop ' + g.id)
  faults.push([g.id, g.at, g.fault].join(','))
}
writeFileSync(prefix + '-faults.csv', faults.join('\n') + '\n')
writeFileSync(
  prefix + '-travel.csv',
  [
    'stroke,y,turns,lift,open,out,paperX,paperY,paperZ,compression,action',
    ...posesOut.map(({ i, y, paper, rise, gap, out, extension }) =>
      [
        i,
        y,
        (y - slide.outY) / slide.lead,
        rise,
        gap,
        out,
        ...paper,
        slide.spring - extension,
        output[i][0],
      ].join(','),
    ),
  ].join('\n') + '\n',
)
