import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodeGather } from '../src/line/gather.ts'
import { handPair, checkBridge } from '../src/line/bridgeCheck.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { foldedAt } from '../src/line/preform.ts'
import { takeRig } from '../src/line/take.ts'
import { nipRig, nipAt, clear } from '../src/line/nip.ts'
import { crossing } from '../src/line/check.ts'
import { Vector3 } from 'three'
import { path } from '../src/line/cycle.ts'
import { machine } from '../src/line/machine.ts'
import { rotating } from '../src/line/turnover.ts'
import { execFileSync, spawnSync } from 'node:child_process'
import type { Part } from '../src/line/machine.ts'
import { closingFiles } from './closing.ts'
import { extendForm, inspect, firstDraw, lastDraw, lastSide } from '../src/line/closing.ts'
import {
  drawRig,
  drawCenter,
  drawEnd,
  drawFrame,
  dockDraw,
  sideEnd,
  sideSwitch,
  sideHeads,
  headYaw,
} from '../src/line/draw.ts'
import { bridge, closingStop, installedWorld } from '../src/line/bridge.ts'
import { indices } from '../src/line/skins.ts'
const bytes = (name: string) =>
  new Uint8Array(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer
const sp = decodeGather(new Uint8Array(readFileSync('public/physics/square.bin')).buffer),
  base = unpackForm(bytes('preform'), bytes('reverse'), bytes('curl'))
const trial = checkBridge(base, sp)
const b = trial.poses[foldedAt]
const origin = b.rest.concat(takeRig(trial.drive, b.q), nipRig())
const errors = new Set()
const docked = drawRig()
function sweep(a: Part[], b: Part[]) {
  for (let p of docked)
    for (let [k, u] of a.entries()) if (crossing(p, u, p, b[k])) errors.add(p.id + ' ' + u.id)
}
let prev = machine(path[0])
for (const step of path) {
  let now = machine(step)
  sweep(prev, now)
  prev = now
}
let prior = trial.poses[0]
for (let step of trial.poses) {
  const spin = prior.q.angle !== step.q.angle
  const shape = (pose: typeof prior) =>
    pose.world.map((u, k) =>
      spin && rotating(u)
        ? {
            ...u,
            center: [0, u.center[1], pose.q.axis],
            size: [2 * trial.summary.radius, u.size[1], 2 * trial.summary.radius],
          }
        : u,
    )
  sweep(shape(prior), shape(step))
  prior = step
}

const sheet = extendForm(base, closingFiles()),
  drive = bridge(sheet)
// Parked crosshead versus the full roller approach, press and withdrawal.
function before(t: number) {
  const k = nipAt(t).k
  return drive
    .parts(foldedAt, k)
    .map((p) => installedWorld(p, closingStop(k)))
    .concat(nipRig(t))
}
let press = before(0)
for (let i = 1; i <= clear; i++) {
  const next = before(i)
  sweep(press, next)
  press = next
}
if (errors.size) throw Error([...errors].join())
// Holds in the controller repeat an unchanged pose. Sweep each motion once.
const separate = process.argv.includes('--alternate')
const end = separate ? sideEnd : drawEnd
const modeName = separate ? 'alternate' : 'draw'
const rows = [[end + 1, origin.length + b.local.length + docked.length, 0].join(' ')]
const out = '.work/line/B09-' + modeName,
  grid = out + '.grid'
mkdirSync('.work/line', { recursive: true })
writeFileSync(grid, new Uint32Array([101250, 202496, (separate ? lastSide : lastDraw) - firstDraw]))
appendFileSync(grid, Buffer.from(indices().all.array.buffer))
const csv = [
  separate
    ? 'stroke,closing,right_x,y,right_z,left_x,left_z,right_edge,left_edge,right_air,left_air,right_yaw_rad,left_yaw_rad'
    : 'stroke,closing,x,y,z,edge_mm,air_mm',
]
let last: Part[] | undefined,
  pairs = 0,
  witness = 0
for (let i = 0; i <= end; i++) {
  const k = i <= drawEnd ? drawFrame(i).closing : lastDraw + i - drawEnd,
    q = closingStop(k),
    v = sheet.skin(q.k),
    tip = i <= drawEnd ? drawCenter(sheet, i) : sideHeads(sheet, i)[0],
    other: [number, number, number] =
      i <= drawEnd ? [-tip[0], tip[1], tip[2]] : sideHeads(sheet, i)[1]
  const tool = drawRig(tip, other),
    local = drive.parts(foldedAt, k),
    parts = local.map((p) => installedWorld(p, q))
  const world = parts.concat(origin, tool)
  if (i >= dockDraw) appendFileSync(grid, Buffer.from(v.buffer, v.byteOffset, v.byteLength))
  rows.push(
    [892 + k - firstDraw, q.sheetZ, 0].join(' '),
    ...local
      .concat(origin, tool)
      .map((p) => [p.id, +rotating(p), ...p.center, ...p.size].join(' ')),
  )
  // Track the relief-side contact using the same affine witness as the roller pass.
  for (const h of drive.pose(q))
    if (h.wing) {
      const j = h.side > 0 ? 3859 : 34 * 225 + 17
      const point = new Vector3()
        .fromArray(v, 3 * j)
        .lerp(new Vector3().fromArray(v, 3 * (j - (h.side > 0 ? 225 : 1))), 0.4)
      witness = Math.max(witness, point.distanceTo(h.ends[0]))
    }
  const r = inspect(sheet, k)
  if (r.gap === null) throw Error('gauge lost')
  csv.push(
    (separate
      ? [
          i,
          k,
          ...tip,
          other[0],
          other[2],
          r.right.offset,
          r.left.offset,
          r.right.gap,
          r.left.gap,
          ...headYaw(sheet, i),
        ]
      : [i, k, ...tip, r.offset, r.gap]
    ).join(','),
  )
  if ([0, dockDraw, drawEnd, sideSwitch, sideEnd].includes(i))
    writeFileSync(out + '-' + i + '.json', JSON.stringify({ tool, parts }))
  for (const tip of [other, tool.find((p) => p.id === 'draw-tip1')!.center])
    if (tip[2] + 1 >= 230 || tip[2] + 115 <= 244 || tip[1] + 20 > 117 || tip[1] < -1)
      throw Error('slide travel')
  if (last)
    for (let j = 0; j < world.length; j++)
      for (let l = j + 1; l < world.length; l++) {
        const a = last[j],
          b = last[l],
          c = world[j],
          d = world[l]
        if (b.group !== 'draw' && !/^turn-\d-/.test(a.id)) continue
        if (b.group !== 'draw' && handPair(a, b, c, d)) continue
        if (
          (a.id.startsWith('draw-guide') && b.id === a.id.replace('guide', 'stem')) ||
          (a.id.startsWith('draw-stem') && b.id === a.id.replace('stem', 'tip'))
        ) {
          if (
            a.center[0] !== b.center[0] ||
            a.center[1] !== b.center[1] ||
            c.center[0] !== d.center[0] ||
            c.center[1] !== d.center[1]
          )
            throw Error('stem axis')
          continue
        }
        if (crossing(a, b, c, d)) throw Error([i, a.id, b.id].join(' '))
        pairs++
      }
  last = world
}
if (witness >= 1.8) throw Error('lost wing support ' + witness)
console.log(pairs, witness, csv[4], csv.at(-1))
writeFileSync(out + '.csv', csv.join('\n') + '\n')
const exe = out + '-check'
execFileSync('c++', ['-std=c++20', '-O3', 'physics/line/turnover.cpp', '-o', exe])
for (const mode of [modeName, modeName + '-f32']) {
  const r = spawnSync(exe, [grid, mode], { input: rows.join('\n') + '\n', encoding: 'utf8' })
  if (r.status !== 0) throw Error(r.stderr || String(r.error))
  console.log(mode, r.stdout.trim())
}
// Lowering one head through the compliance must trip the hard-core check.
const bad = rows.map((s) => {
  if (!s.startsWith('draw-tip1 ')) return s
  const col = s.split(' ')
  col[4] = String(Number(col[4]) - 1)
  return col.join(' ')
})
const failed = spawnSync(exe, [grid, modeName], { input: bad.join('\n') + '\n', encoding: 'utf8' })
if (failed.status !== 1 || !failed.stderr.includes('unresolved draw-tip1'))
  throw Error('no draw interference control ' + failed.stderr)
console.log('negative control', failed.stderr.trim())

if (separate) {
  let stroke = -1
  const late = rows.map((row, i) => {
    if (!i) return row
    if (row.split(' ').length === 3) stroke++
    if (stroke <= sideSwitch || !row.startsWith('draw-tip-1 ')) return row
    const col = row.split(' ')
    col[4] = String(Number(col[4]) - 1)
    return col.join(' ')
  })
  const r = spawnSync(exe, [grid, modeName], { input: late.join('\n') + '\n', encoding: 'utf8' })
  if (r.status !== 1 || !r.stderr.includes('unresolved draw-tip-1'))
    throw Error('no left interference control ' + r.stderr)
  console.log('left negative control', r.stderr.trim())
}
