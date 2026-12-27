import { auditSideSeal } from './sideSeal.ts'
import proof from '../src/line/sideSeal.json' with { type: 'json' }
import { exportBridge } from './bridge.ts'
import { bridge, installedWorld } from '../src/line/bridge.ts'
import { sweepProbe } from './probe.ts'
import { installedProbe, probeRig } from '../src/line/probe.ts'
import { gatherAt, gatherRig } from '../src/line/gather.ts'
import { machine } from '../src/line/machine.ts'
import { path, formStart } from '../src/line/cycle.ts'
import { diskAudit } from '../src/line/contactDisk.ts'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { readFileSync, writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { decodeGather, travel } from '../src/line/gather.ts'
import { fixture, program, rim } from '../src/line/handoff.ts'
import {
  sequence,
  phases,
  liftAt,
  exchangeAt,
  insertAt,
  releaseAt,
  heldAt,
  clampAt,
  formRig,
  sideAt,
  topAt,
  open,
  peak,
  turn,
  sideLoad,
  railMin,
} from '../src/line/preform.ts'
import { driveData } from './formDrive.ts'
import { unpackForm, readSite, edgeX } from '../src/line/preformSheet.ts'
import { validateForm, propLoad } from '../src/line/preformCheck.ts'
import { d } from '../src/line/cycle.ts'
import reference from '../src/line/preform.json' with { type: 'json' }

export function exportForm() {
  const file = readFileSync('public/physics/preform.bin')
  if (createHash('sha256').update(file).digest('hex') !== reference.hash) throw Error('B07 data')
  const sheet = unpackForm(Uint8Array.from(gunzipSync(file)).buffer)
  const full = lineSheet()
  for (let k = 0; k <= full.count; k++) {
    if (k > 34 && k < fixture.first) continue
    const source = full.poles(k)
    if (sheet.poles(k <= 34 ? k : open + k - fixture.first).some((x, i) => x !== source[i]))
      throw Error('B07 control net ' + k)
  }
  if (JSON.stringify(driveData(full, sheet)) !== JSON.stringify(reference.drive))
    throw Error('B07 drive')
  if (
    travel.lowerSeat !== fixture.lowerSeat ||
    travel.lowerY !== fixture.lowerY ||
    travel.datum !== fixture.datum
  )
    throw Error('A04 receiver')
  const plan = program(full)
  let deviation = 0
  for (let i = 1; i <= plan.marks[2]; i++) {
    const p = plan.nodes[i],
      q = sequence[liftAt - plan.marks[2] + i]
    if (!q.tip || q.k - open !== p.k - fixture.first) throw Error('prelift timeline')
    deviation = Math.max(deviation, Math.hypot(q.y - p.y, q.z - d.deck - p.z))
    for (const upper of [true, false]) {
      const skin = sheet.skin(q.k)
      for (const [j, v] of rim(full, p.k, upper).entries()) {
        v.z += d.deck
        deviation = Math.max(
          deviation,
          v.distanceTo(readSite(skin, upper ? 'tip' : 'lower', j + 1)),
        )
      }
    }
  }
  // The shared line adds a longer approach and a separate venting stop.
  // All motion after staging at Y=-78 must agree with the proven bench.
  for (let i = plan.marks[2]; i < plan.nodes.length; i++) {
    const p = plan.nodes[i]
    const raw = liftAt + 1 + i - plan.marks[2] + Number(i > plan.marks[4])
    const index = raw + (raw > heldAt ? clampAt - heldAt : 0)
    const q = sequence[index]
    if (p.k !== q.k - open + fixture.first) throw Error('changed sheet index ' + i)
    deviation = Math.max(
      deviation,
      Math.hypot(q.y - p.y, q.z - d.deck - p.z, q.ballY - p.ballY, q.ballZ - d.deck - p.ballZ),
    )
  }
  const beam = propLoad()
  if (!(deviation < 1e-9 && beam.margin > 0)) throw Error('B07 transfer')
  const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
  if (sheet.peak !== peak || sheet.turn !== turn) throw Error('stale timeline')
  exportBridge(sheet, spline)
  const contact = diskAudit(sheet),
    display = diskAudit(sheet, undefined, true)
  const railMargin = Math.min(...sequence.map((q) => q.sx - 5 - railMin))
  const { rows, summary } = auditSideSeal(sheet)
  const displaySeal = auditSideSeal(sheet, true).summary
  if (JSON.stringify(summary) !== JSON.stringify(proof)) throw Error('stale B07 lip travel')
  writeFileSync(
    '.work/line/B07-lip.csv',
    [
      'k,sz_mm,left_min_mm,left_max_mm,right_min_mm,right_max_mm',
      ...rows.map(({ k, sz, values }) => [k, sz, ...values].join(',')),
    ].join('\n') + '\n',
  )
  const report = {
    seal: summary,
    displaySeal,
    probe: sweepProbe(),
    railMargin,
    contact,
    display,
    load: sideLoad(),
    gap: Math.abs(edgeX(sheet.skin(turn))),
    oldGap: Math.abs(edgeX(sheet.skin(34))),
    ...validateForm(
      sheet,
      spline,
      bridge(sheet)
        .parts(0)
        .map((p) => installedWorld(p, sequence[0])),
    ),
    deviation,
    beam,
    hash: reference.hash,
  }
  console.log('B07', report)
  const save = (name: string, data: unknown) =>
    writeFileSync('.work/line/B07-' + name, typeof data === 'string' ? data : JSON.stringify(data))
  save('report.json', report)
  save('cycle.json', { phases, liftAt, exchangeAt, heldAt, sequence })
  const stations = [liftAt, insertAt, exchangeAt, releaseAt, heldAt, clampAt + 3]
  writeFileSync(
    '.work/line/B09-installed.json',
    JSON.stringify({
      fixture: installedProbe,
      exchangeAt,
      heldAt,
      receiver: gatherRig(gatherAt(27, spline)).filter(
        (p) => p.group === 'seat' || p.group === 'tongue',
      ),
      stations: stations.map((i) => {
        const pose = sequence[i]
        const lower = readSite(sheet.skin(pose.k), 'lower')
        return {
          i,
          pose,
          lower,
          probe: probeRig(pose),
          support: formRig(pose),
          tool: machine(path[formStart + i]).filter((p) => p.group === 'tool1'),
          seated: i <= exchangeAt ? plan.nodes[plan.marks[4]] : null,
        }
      }),
    }),
  )
  save(
    'layout.json',
    [0, 6, 40, sideAt, topAt, 6 + open, liftAt].map((i) => ({ i, parts: formRig(sequence[i]) })),
  )
  const columns = Object.keys(sequence[0]) as (keyof (typeof sequence)[number])[]
  save(
    'travel.csv',
    [['node', ...columns], ...sequence.map((q, i) => [i, ...columns.map((k) => q[k])])]
      .map((row) => row.join(','))
      .join('\n') + '\n',
  )
}
