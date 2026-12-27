import { writeFileSync } from 'node:fs'
import { type checkBridge } from '../src/line/bridgeCheck.ts'
import { crossing } from '../src/line/check.ts'
import { gatherAt, gatherRig, type GatherSpline } from '../src/line/gather.ts'
import { path, formStart, formEnd } from '../src/line/cycle.ts'
import { machine, type Part } from '../src/line/machine.ts'
import { nipRig, nipAt, clear, touch, dock, pressed, punch } from '../src/line/nip.ts'
import { takeRig } from '../src/line/take.ts'
import { rig, program } from '../src/line/leaf.ts'
import { bridge, installedWorld, closingStop } from '../src/line/bridge.ts'
import { foldedAt } from '../src/line/preform.ts'
import { rotating } from '../src/line/turnover.ts'
import { type FormSheet } from '../src/line/preformSheet.ts'
import { extendForm, strokes } from '../src/line/closing.ts'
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
  const rows = [[clear + 1, nipRig().length + origin.local.length + fixed.length, 0].join(' ')]
  const trace = ['index,stroke,y,lowerZ,upperZ,nominalGap']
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
        if (x.id.startsWith('nip-stem') && v.id === x.id.replace('stem', 'ball')) continue
        if (crossing(a[j], a[l], x, v)) throw Error('B09-P clash ' + [i, x.id, v.id])
        pairs++
      }
    }
    if ([0, dock + 2, touch, pressed].includes(i)) layouts.push({ i, tool: p, parts })
    trace.push([i, k, y, lo, hi, hi - lo - 2 * punch.r].join(','))
    rows.push(
      [510 + k, q.sheetZ, 0].join(' '),
      ...p.concat(local, fixed).map((v) => [v.id, +rotating(v), ...v.center, ...v.size].join(' ')),
    )
    a = b
  }
  writeFileSync('.work/line/B09-press.csv', trace.join('\n') + '\n')
  writeFileSync('.work/line/B09-press-layout.json', JSON.stringify(layouts))
  return {
    pairs,
    parkedChecks,
    sweeps: check('.work/line/B09-close.grid', 'nip', rows.join('\n') + '\n'),
  }
}
