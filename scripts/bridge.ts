import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { checkBridge } from '../src/line/bridgeCheck.ts'
import {
  sequence,
  exchangeAt,
  heldAt,
  clampAt,
  rodClear,
  foldedAt,
  raisedAt,
  turnedAt,
  landedAt,
  withdrawAt,
  open,
  station,
} from '../src/line/preform.ts'
import { type FormSheet } from '../src/line/preformSheet.ts'
import { type GatherSpline } from '../src/line/gather.ts'
import { rotating, turnaround } from '../src/line/turnover.ts'
import { checkGather } from '../src/line/gatherCheck.ts'
import { lineSheet } from './lineSheet.ts'
import ref from '../src/line/preform.json' with { type: 'json' }

export function exportBridge(sheet: FormSheet, spline: GatherSpline) {
  const dir = '.work/line/B10-',
    grid = '.work/line/B07.grid.lift'
  const { poses, drive, summary } = checkBridge(sheet, spline)
  const parked = poses[0].world.slice(0, summary.parts)
  const transport = checkGather(spline, undefined, parked)
  const base = turnaround(lineSheet())
  let deviation = 0
  for (const { q } of poses.slice(clampAt, landedAt + 1)) {
    const target = base.nodes[q.jawK + 7]
    const hands = drive.pose(q)
    for (const [j, h] of hands.entries()) {
      for (let k = 0; k < 2; k++)
        deviation = Math.max(deviation, h.ends[k].distanceTo(target.hands[j].ends[k]))
    }
  }
  if (!(deviation < 1e-9)) throw Error('B10 material indexing')
  const motion = poses.slice(heldAt, withdrawAt + 1)
  const text =
    [
      [motion.length, motion[0].world.length, 0].join(' '),
      ...motion.map(({ q, local, rest }) =>
        [
          [q.k - open + 148, q.sheetZ, Number(q.angle === Math.PI)].join(' '),
          ...local.concat(rest).map((p) => {
            const c = [...p.center]
            if (rotating(p)) c[2] += q.axis - q.sheetZ
            return [p.id, Number(rotating(p)), ...c, ...p.size].join(' ')
          }),
        ].join('\n'),
      ),
    ].join('\n') + '\n'
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const report = JSON.parse(readFileSync('.work/line/B07-solid.json', 'utf8'))
  if (report.hash !== ref.hash || report.reports[1].sha256 !== hash(readFileSync(grid)))
    throw Error('installed B10 grid')
  const exe = dir + 'check'
  execFileSync('c++', [
    '-std=c++20',
    '-O3',
    '-ffp-contract=off',
    'physics/line/turnover.cpp',
    '-o',
    exe,
  ])
  const sweeps = ['installed', 'installed-f32'].map((mode) => {
    const run = spawnSync(exe, [grid, mode], { input: text, encoding: 'utf8' })
    if (run.status !== 0) throw Error(mode + ' ' + run.stderr)
    return run.stdout.trim()
  })
  const stations = [
    exchangeAt,
    heldAt,
    clampAt,
    rodClear,
    foldedAt,
    raisedAt,
    turnedAt,
    landedAt,
    withdrawAt,
  ]
  const layouts = stations.map((i) => ({ i, parts: poses[i].world.slice(0, summary.parts) }))
  const trace = poses.map(({ q, world }, i) => [
    i,
    q.axis,
    q.angle,
    q.receiver,
    q.grip,
    q.landed,
    ...world.filter((p) => /^turn-\d-pad/.test(p.id)).flatMap((p) => p.center),
  ])
  const csv =
    [
      [
        'node',
        'axisZ',
        'angle_rad',
        'offsetY',
        'grip',
        'landed',
        ...layouts[0].parts
          .filter((p) => /^turn-\d-pad/.test(p.id))
          .flatMap((p) => ['X', 'Y', 'Z'].map((k) => p.id + '-' + k)),
      ],
      ...trace,
    ]
      .map((row) => row.join(','))
      .join('\n') + '\n'
  writeFileSync(dir + 'travel.csv', csv)
  writeFileSync(dir + 'layout.json', JSON.stringify(layouts))
  const audit = {
    ...summary,
    station,
    transport,
    deviation,
    sweeps,
    hash: ref.hash,
    travel: hash(Buffer.from(csv)),
  }
  writeFileSync(dir + 'report.json', JSON.stringify(audit))
  console.log('installed B10', audit)
}
