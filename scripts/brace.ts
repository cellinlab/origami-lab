// B09-H. Replay the same controller poses, including both dwells,
// over the previously verified 92-interval B09-D/S shell.
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { execFileSync, spawnSync } from 'node:child_process'
import { closingFiles } from './closing.ts'
import { checkBridge } from '../src/line/bridgeCheck.ts'
import { bridge, closingStop, installedWorld } from '../src/line/bridge.ts'
import { braceAt, cage, seated } from '../src/line/brace.ts'
import { gripLoad, requiredGrip } from '../src/line/braceLoad.ts'
import { crossing } from '../src/line/check.ts'
import { extendForm, firstDraw } from '../src/line/closing.ts'
import { advanceRun, virtualInput, initial, logCSV } from '../src/line/controller.ts'
import { path } from '../src/line/cycle.ts'
import { drawRig, drawCenter, drawEnd, sideHeads } from '../src/line/draw.ts'
import { feedEnd, withFeeder } from '../src/line/feeder.ts'
import { decodeGather } from '../src/line/gather.ts'
import { branch, inspectedFrame, inspectionCourse } from '../src/line/inspection.ts'
import { machine, type Part } from '../src/line/machine.ts'
import { clear, nipAt } from '../src/line/nip.ts'
import { outputRig } from '../src/line/output.ts'
import { foldedAt } from '../src/line/preform.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { takeRig } from '../src/line/take.ts'
import { rotating } from '../src/line/turnover.ts'
import { createHash } from 'node:crypto'

const base = '.work/line/B09-',
  out = base + 'brace'
const bytes = (name: string) =>
  Uint8Array.from(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer
const sp = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
const baseSheet = unpackForm(bytes('preform'), bytes('reverse'), bytes('curl'))
const trial = checkBridge(baseSheet, sp)
const sheet = extendForm(baseSheet, closingFiles())
const drive = bridge(sheet)
const pose = trial.poses[foldedAt]
const fixed = pose.rest.concat(takeRig(trial.drive, pose.q), outputRig())
const home = cage()
let pairs = 0
function sweep(old: Part[], next: Part[], moving: number, internal = true) {
  for (let i = 0; i < moving; i++)
    for (let j = internal ? i + 1 : moving; j < old.length; j++) {
      const a = old[i],
        b = old[j],
        c = next[i],
        d = next[j]
      if (a.id !== c.id || b.id !== d.id) throw Error('reordered shapes')
      if (a.id.startsWith('brace-post') && b.id === a.id.replace('post', 'ball')) continue
      if (a.id.startsWith('nip-pin') && b.id === 'nip-roller' + a.id.slice(7)) continue
      if (a.id.startsWith('nip-ear') && b.id === 'nip-pin' + a.id.replace(/^nip-ear-?1-/, ''))
        continue
      const hit = crossing(a, b, c, d)
      if (hit) throw Error([a.id, b.id, hit.lo, hit.hi].join(' '))
      pairs++
    }
}
let prior = home.parts.concat(machine(path[0]))
for (const q of path) {
  const next = home.parts.concat(machine(q))
  sweep(prior, next, home.parts.length, false)
  prior = next
}
// Rotor spin leaves all Y coordinates unchanged. Its whole bounding
// interval must be clear of the parked fingers.
let prev = trial.poses[0]
for (const p of trial.poses) {
  const spin = prev.q.angle !== p.q.angle
  const shape = (q: typeof p) =>
    home.parts.concat(
      q.world.map((h) => {
        if (!spin || !rotating(h)) return h
        return {
          ...h,
          center: [0, h.center[1], q.q.axis],
          size: [2 * trial.summary.radius, h.size[1], 2 * trial.summary.radius],
        } as Part
      }),
      takeRig(trial.drive, q.q),
    )
  sweep(shape(prev), shape(p), home.parts.length, false)
  prev = p
}
const armed = (i: number) => {
  const { parts, frame } = cage(i)
  const q = closingStop(nipAt(i).k)
  const fingers = drive.parts(foldedAt, nipAt(i).k).map((p) => installedWorld(p, q))
  // During rolling, all new parts are behind the entire sheet in Y.
  const y = Math.max(...parts.map((p) => p.center[1] + p.size[1] / 2))
  const v = sheet.skin(q.k)
  for (let j = 1; j < v.length; j += 3) if (v[j] <= y + 1) throw Error('stowed finger near paper')
  return parts.concat(frame, fingers, drawRig(), fixed)
}
prior = armed(0)
for (let i = 1; i <= clear; i++) {
  const now = armed(i)
  sweep(prior, now, home.parts.length)
  prior = now
}
const course = withFeeder(inspectionCourse(sheet, 3, 'brace'))
const full = advanceRun(initial(), 1e6, virtualInput('', course), course)
if (full.log.at(-1)?.id !== 'B09-Q' || full.phase !== 'tripped') throw Error('brace controller')
writeFileSync(out + '-io.csv', logCSV(full, course))
const first = branch + clear
const end = full.pos - feedEnd - first - 1
const files: string[] = []
const grid = base + 'alternate.grid'
const fd = readFileSync(grid)
const hash = (s: Uint8Array) => createHash('sha256').update(s).digest('hex')
const csv = [
  'index,node,stroke,brace,roller_y,slide,tip_y,lower_z,upper_z,free_um,held_um,free_peak_um,held_peak_um,bottom_mN,top_mN,shear_mN,right_mN,left_mN,mu',
]
let last: Part[] = []
let skin = -1
for (let i = 0; i <= end; i++) {
  const q = inspectedFrame(first + i, 'brace')
  const t = q.drawStroke!,
    u = q.braceStroke ?? 0,
    k = q.closing!
  const { parts, frame } = cage(clear, u)
  const head = t <= drawEnd ? drawRig(drawCenter(sheet, t)) : drawRig(...sideHeads(sheet, t))
  const close = closingStop(k)
  const rotor = drive.parts(foldedAt, k)
  const others = fixed.concat(head)
  const local = rotor.map((p) => installedWorld(p, close))
  const shapes = parts.concat(frame, others, local)
  if (i) {
    try {
      sweep(last, shapes, parts.length + frame.length)
    } catch (e) {
      throw Error('interval ' + i + ' ' + e)
    }
  }
  // Repeated approach/exit poses at k=382 and k=479 use the same mesh.
  const j = Math.max(0, k - firstDraw)
  if (skin !== j) {
    const start = 12 + 202496 * 12 + j * 101250 * 24
    const v = sheet.skin(close.k)
    if (
      hash(fd.subarray(start, start + v.byteLength)) !==
      hash(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
    )
      throw Error('mismatched sheet ' + j)
    skin = j
  }
  if (!i) files.push([end + 1, shapes.length, 0].join(' '))
  files.push(
    [892 + j, close.sheetZ, 0].join(' '),
    ...parts
      .concat(frame, others, rotor)
      .map((p) => [p.id, +rotating(p), ...p.center, ...p.size].join(' ')),
  )
  const r = braceAt(u)
  const load =
    u === seated && t > drawEnd ? Object.values(gripLoad(t - drawEnd)) : Array(10).fill('')
  csv.push(
    [i, first + feedEnd + i, t, u, r.y, r.slide, r.tipY, r.lower, r.upper, ...load].join(','),
  )
  if ([0, 35, 38, 71, 104, 110].includes(i))
    writeFileSync(out + '-' + i + '.json', JSON.stringify({ i, parts, frame, head, jaws: local }))
  last = shapes
}
console.log('pairs', pairs, 'threshold', requiredGrip, 'strokes', end, 'last', full.pos)
writeFileSync(out + '.csv', csv.join('\n') + '\n')
const exe = out + '-check'
execFileSync('c++', ['-std=c++20', '-O3', 'physics/line/turnover.cpp', '-o', exe])
function replay(mode: string, lines: string[], expected?: string) {
  const r = spawnSync(exe, [grid, mode], { input: lines.join('\n') + '\n', encoding: 'utf8' })
  if (expected ? r.status !== 1 || !r.stderr.includes('unresolved ' + expected) : r.status !== 0)
    throw Error(mode + ' ' + r.stderr)
  console.log(mode, r.stdout.trim(), r.stderr.trim())
}
for (const m of ['brace', 'brace-f32']) replay(m, files)
for (const [name, dz] of [
  ['brace-ball0', 0.4],
  ['brace-ball1', -0.4],
] as const) {
  const bad = files.map((line) => {
    if (!line.startsWith(name + ' ')) return line
    const col = line.split(' ')
    col[4] = String(+col[4] + dz)
    return col.join(' ')
  })
  replay('brace', bad, name)
}
