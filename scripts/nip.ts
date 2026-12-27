import { writeFileSync, appendFileSync } from 'node:fs'
import { type checkBridge } from '../src/line/bridgeCheck.ts'
import { crossing } from '../src/line/check.ts'
import { gatherAt, gatherRig, type GatherSpline } from '../src/line/gather.ts'
import { path, formStart, formEnd } from '../src/line/cycle.ts'
import { machine, type Part } from '../src/line/machine.ts'
import {
  nipRig,
  rollAt,
  nipAt,
  clear,
  touch,
  dock,
  pressed,
  released,
  probeAt,
  peak,
  punch,
} from '../src/line/nip.ts'
import { takeRig } from '../src/line/take.ts'
import { rig, program } from '../src/line/leaf.ts'
import { bridge, installedWorld, closingStop } from '../src/line/bridge.ts'
import { foldedAt } from '../src/line/preform.ts'
import { rotating } from '../src/line/turnover.ts'
import { type FormSheet } from '../src/line/preformSheet.ts'
import { indices } from '../src/line/skins.ts'
import { extendForm, strokes, inspect } from '../src/line/closing.ts'
import { closingFiles } from './closing.ts'

type Trial = ReturnType<typeof checkBridge>
function parked(trial: Trial, spline: GatherSpline) {
  const home = nipRig()
  // The A03 table is separated in X, including during roll about X.
  const left = Math.min(...home.map((p) => p.center[0] - p.size[0] / 2))
  const right = Math.max(...program.flatMap((p) => rig(p).map((b) => b.center[0] + b.size[0] / 2)))
  if (right >= left) throw Error('press near leaf')
  const gather = Array.from({ length: 29 }, (_, i) => gatherRig(gatherAt(i, spline)))
  const last = trial.poses[0].world.length - gather[0].length
  let checks = 0
  const get = (i: number) => {
    const active = i >= formStart && i <= formEnd
    const b = trial.poses[active ? i - formStart : 0]
    return b.world
      .slice(0, last - machine(path[0]).length)
      .concat(machine(path[i]), takeRig(trial.drive, b.q))
  }
  function sweep(a: Part[], b: Part[]) {
    for (const [j, p] of a.entries()) {
      if (p.id !== b[j].id) throw Error('parked press misalignment')
      for (const h of home) {
        if (crossing(h, p, h, b[j])) throw Error('B09-P parked ' + [h.id, p.id])
        checks++
      }
    }
  }
  let old = get(0)
  for (let i = 1; i < path.length; i++) {
    const next = get(i)
    sweep(old, next)
    old = next
  }
  // All turning parts rotate around Y and the full Y range is fixed.
  // A04's rolls about X are on the two yokes, separated in X or Y
  // from the parked arm, including their boots.
  for (let i = 1; i < gather.length; i++) sweep(gather[i - 1], gather[i])
  return checks
}
export function exportNip(
  trial: Trial,
  spline: GatherSpline,
  base: FormSheet,
  check: (grid: string, mode: string, text: string) => string[],
) {
  const parkedChecks = parked(trial, spline)
  const sheet = extendForm(base, closingFiles())
  const drive = bridge(sheet)
  const origin = trial.poses[foldedAt],
    fixed = origin.rest.concat(takeRig(drive, origin.q))
  const header = (n: number) =>
    [n, nipRig().length + origin.local.length + fixed.length, 0].join(' ')
  const rows = [header(clear + 1 - (released - pressed))]
  const extra = [header(released - pressed + 1)]
  const grid = '.work/line/B09-deflection.grid'
  writeFileSync(grid, new Uint32Array([101250, 202496, peak - pressed]))
  appendFileSync(grid, Buffer.from(indices().all.array.buffer))
  const readings = ['index,upperTravel_um,upperDelta_mN,lowerDelta_mN,air_mm,edge_mm']
  const trace = ['index,stroke,y,lowerZ,upperZ,nominalGap,lower_rad,upper_rad']
  const layouts = []
  let pairs = 0,
    a: Part[] = []
  if (nipAt(clear).k !== strokes || JSON.stringify(nipRig(clear)) !== JSON.stringify(nipRig()))
    throw Error('B09-P not home')
  for (let i = 0; i <= clear; i++) {
    const { y, lo, hi, k } = nipAt(i)
    const q = closingStop(k),
      p = nipRig(i)
    const local = drive.parts(foldedAt, k)
    const parts = local.map((h) => installedWorld(h, q))
    const b = p.concat(parts, fixed)
    if (!i) a = b
    for (let j = 0; j < p.length; j++) {
      const x = p[j]
      if (x.size.some((d) => !(d > 0))) throw Error('B09-P dimensions')
      for (let l = j + 1; l < b.length; l++) {
        const v = b[l]
        // Each captive pin runs through both ears and its own crowned
        // roller. The CAD round-trip checks the actual bores and clearance.
        if (x.id.startsWith('nip-pin') && v.id === 'nip-roller' + x.id.slice(7)) continue
        if (x.id.startsWith('nip-ear') && v.id === 'nip-pin' + x.id.replace(/^nip-ear-?1-/, ''))
          continue
        if (crossing(a[j], a[l], x, v)) throw Error('B09-P clash ' + [i, x.id, v.id])
        pairs++
      }
    }
    if ([0, dock + 2, touch, touch + 82, pressed, peak].includes(i))
      layouts.push({ i, tool: p, parts })
    const roll = rollAt(i)
    trace.push([i, k, y, lo, hi, hi - lo - 2 * punch.r, roll.lower, roll.upper].join(','))
    const record = [
      [510 + k, q.sheetZ, 0].join(' '),
      ...p.concat(local, fixed).map((v) => [v.id, +rotating(v), ...v.center, ...v.size].join(' ')),
    ]
    if (i <= pressed || i > released) rows.push(...record)
    if (i >= pressed && i <= released) {
      if (i <= peak) appendFileSync(grid, sheet.skin(q.k))
      if (JSON.stringify(local) !== JSON.stringify(drive.parts(foldedAt, strokes)))
        throw Error('grips moved during probe')
      const r = inspect(sheet, k),
        m = probeAt(i)
      if (r.gap === null || m.upper > 3 || m.lower > 3) throw Error('B09 probe out of range')
      readings.push([i, m.um, m.upper, m.lower, r.gap, r.offset].join(','))
      extra.push(...record)
    }
    a = b
  }
  writeFileSync('.work/line/B09-deflection.csv', readings.join('\n') + '\n')
  writeFileSync('.work/line/B09-press.csv', trace.join('\n') + '\n')
  writeFileSync('.work/line/B09-press-layout.json', JSON.stringify(layouts))
  return {
    pairs,
    parkedChecks,
    deflection: check(grid, 'probe', extra.join('\n') + '\n'),
    sweeps: check('.work/line/B09-close.grid', 'nip', rows.join('\n') + '\n'),
  }
}
