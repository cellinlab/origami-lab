import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { blocks, extendForm, strokes, inspect, screenMM } from '../src/line/closing.ts'
import { bridge, frontGuide, frontRod, closingStop, installedWorld } from '../src/line/bridge.ts'
import { handPair, type checkBridge } from '../src/line/bridgeCheck.ts'
import { crossing } from '../src/line/check.ts'
import { type FormSheet } from '../src/line/preformSheet.ts'
import { foldedAt } from '../src/line/preform.ts'
import { rotating, rig } from '../src/line/turnover.ts'
import { takeRig } from '../src/line/take.ts'
import { indices } from '../src/line/skins.ts'

export function closingFiles() {
  return blocks.map(([name, { hash }]) => {
    const bytes = readFileSync('public/physics/' + name + '.bin')
    if (createHash('sha256').update(bytes).digest('hex') !== hash)
      throw Error('closure asset ' + name)
    return Uint8Array.from(gunzipSync(bytes)).buffer
  })
}

export function exportClosing(
  base: FormSheet,
  origin: ReturnType<typeof checkBridge>['poses'][number],
  check: (grid: string, mode: string, text: string) => string[],
) {
  const sheet = extendForm(base, closingFiles())
  const drive = bridge(sheet)
  const prefix = '.work/line/B09-close'
  const grid = prefix + '.grid'
  const fixed = origin.rest.concat(takeRig(drive, origin.q))
  const rows = [[strokes + 1, origin.local.length + fixed.length, 0].join(' ')]
  const pads = origin.local.filter((p) => p.id.includes('-pad'))
  const trace = [
    [
      'stroke',
      'angle_rad',
      'axisZ',
      'edgeOffset',
      'completeColumns',
      'maxAir',
      ...pads.flatMap((p) => ['X', 'Y', 'Z'].map((axis) => p.id + '-' + axis)),
    ].join(','),
  ]
  writeFileSync(grid, new Uint32Array([101250, 202496, strokes]))
  appendFileSync(grid, Buffer.from(indices().all.array.buffer))
  let prev = origin.world.concat(fixed.slice(origin.rest.length))
  let pairs = 0,
    margin = Infinity,
    contact = 0,
    firstFull = -1
  for (let i = 0; i <= strokes; i++) {
    const q = closingStop(i)
    const v = sheet.skin(q.k)
    const local = drive.parts(foldedAt, i)
    const parts = local.map((p) => installedWorld(p, q))
    const world = parts.concat(fixed)
    if (!i && JSON.stringify(prev) !== JSON.stringify(world))
      throw Error('B10 discontinuous hardware')
    for (let j = 0; j < parts.length && i; j++) {
      const x = prev[j]
      if (!/^turn-\d-/.test(x.id)) continue
      for (let l = j + 1; l < prev.length; l++) {
        const y = prev[l]
        if (handPair(x, y, world[j], world[l])) continue
        if (crossing(x, y, world[j], world[l]))
          throw Error('B09 closing collision ' + [i, x.id, y.id])
        pairs++
      }
    }
    // A fixed point 40% along a skin edge stays inside each lower
    // wing pad. Its relative displacement is affine on every span.
    for (const h of drive.pose(q)) {
      if (h.wing) {
        const j = h.side > 0 ? 3859 : 34 * 225 + 17
        const witness = new Vector3()
          .fromArray(v, 3 * j)
          .lerp(new Vector3().fromArray(v, 3 * (j - (h.side > 0 ? 225 : 1))), 0.4)
        contact = Math.max(contact, witness.distanceTo(h.ends[0]))
      } else
        for (const p of h.ends) margin = Math.min(margin, Math.abs(p.x) + frontRod - frontGuide - 4)
    }
    const read = inspect(sheet, i)
    const full = read.rows.filter((r) => r.gaps.length === 3).length
    if (firstFull === -1 && read.gap !== null) firstFull = i
    trace.push(
      [
        i,
        q.angle,
        q.axis,
        read.offset,
        full,
        read.gap ?? '',
        ...parts.filter((p) => p.id.includes('-pad')).flatMap((p) => p.center),
      ].join(','),
    )
    rows.push(
      [510 + i, q.sheetZ, 0].join(' '),
      ...local.concat(fixed).map((p) => [p.id, +rotating(p), ...p.center, ...p.size].join(' ')),
    )
    appendFileSync(grid, Buffer.from(v.buffer, v.byteOffset, v.byteLength))
    prev = world
    if (i === strokes) writeFileSync(prefix + '-layout.json', JSON.stringify({ i, parts }))
  }
  if (!(contact < rig.ball && margin > 0 && firstFull > 0)) throw Error('B09 contact or motion')
  const csv = trace.join('\n') + '\n'
  writeFileSync(prefix + '.csv', csv)
  return {
    strokes,
    pairs,
    margin,
    contact,
    firstFull,
    screenMM,
    travel: createHash('sha256').update(csv).digest('hex'),
    end: inspect(sheet, strokes),
    sweeps: check(grid, 'close', rows.join('\n') + '\n'),
  }
}
