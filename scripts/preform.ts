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
  for (let k = 0; k <= fixture.liftEnd; k++) {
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
  const beam = propLoad()
  if (!(deviation < 1e-9 && beam.margin > 0)) throw Error('B07 transfer')
  const spline = decodeGather(Uint8Array.from(readFileSync('public/physics/square.bin')).buffer)
  if (sheet.peak !== peak || sheet.turn !== turn) throw Error('stale timeline')
  const contact = diskAudit(sheet),
    display = diskAudit(sheet, undefined, true)
  const railMargin = Math.min(...sequence.map((q) => q.sx - 5 - railMin))
  const report = {
    railMargin,
    contact,
    display,
    load: sideLoad(),
    gap: Math.abs(edgeX(sheet.skin(turn))),
    oldGap: Math.abs(edgeX(sheet.skin(34))),
    ...validateForm(sheet, spline),
    deviation,
    beam,
    hash: reference.hash,
  }
  console.log('B07', report)
  const save = (name: string, data: unknown) =>
    writeFileSync('.work/line/B07-' + name, typeof data === 'string' ? data : JSON.stringify(data))
  save('report.json', report)
  save('cycle.json', { phases, liftAt, sequence })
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
