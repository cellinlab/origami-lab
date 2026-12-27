import { nipRig } from '../src/line/nip.ts'
import { exportNip } from './nip.ts'
import { exportClosing } from './closing.ts'
import { takeCheck } from '../src/line/takeCheck.ts'
import { takePlan } from './takeSweep.ts'
import { takeRig } from '../src/line/take.ts'
import { support, survey } from '../src/line/transit.ts'
import { verifyEdge } from './edgeContact.ts'
import { curlDrive } from './curlDrive.ts'
import curl from '../src/line/curl.json' with { type: 'json' }
import { backDrive } from './backDrive.ts'
import { reverseSheet } from './reverseSheet.ts'
import { checkContact } from './reverseContact.ts'
import { dump } from '../physics/petal/grid.ts'
import { rig } from '../src/line/turnover.ts'
import back from '../src/line/back.json' with { type: 'json' }
import rev from '../src/line/reverse.json' with { type: 'json' }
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
  lockAt,
  splitAt,
  arriveAt,
  surveyAt,
  unloadAt,
  takeStart,
  takeLift,
  takeEnd,
  rejoinAt,
  wingsOut,
  backSeal,
  clearedAt,
  backLift,
  backInsert,
  backExchange,
  backHold,
  crestAt,
  edgeSeal,
  edgeStop,
  followAt,
  reseatAt,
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
  const trial = checkBridge(sheet, spline)
  const { poses, drive, summary } = trial
  const take = takeCheck(trial, sheet, spline)
  const parked = poses[0].world.slice(0, summary.parts)
  const transport = checkGather(spline, undefined, parked.concat(nipRig()))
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
  const path = reverseSheet(lineSheet())
  if (JSON.stringify(backDrive(path)) !== JSON.stringify(back)) throw Error('back drive stale')
  if (path.poles(0).some((x, i) => x !== sheet.poles(sheet.last)[i])) throw Error('back seam')
  const { track, ...coverage } = checkContact(path)
  const dy = station.land - rig.landZ
  const stop = sequence[backExchange]
  const contact = track.at(-1)!.ball
  if (stop.ballY !== contact.y || Math.abs(stop.ballZ - contact.z - dy) > 1e-9)
    throw Error('wrong back contact')
  const backGrid = dir + 'pick.grid'
  dump(path, backGrid, 224)
  const plan = (motion: typeof poses, reverse: boolean) =>
    [
      [motion.length, motion[0].world.length, 0].join(' '),
      ...motion.map(({ q, local, rest }) =>
        [
          [
            reverse ? 510 + q.reverseK + q.curlK : q.k - open + 148,
            q.sheetZ,
            Number(q.angle === Math.PI),
          ].join(' '),
          ...local.concat(rest).map((p) => {
            const c = [...p.center]
            // Subtract sheet translation in world space. For rotor-local
            // points the flipped local X axis points towards the A station.
            c[0] += rotating(p) ? q.cart : -q.cart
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
  if (hash(readFileSync(backGrid)) !== rev.grid) throw Error('back grid')
  const check = (grid: string, modeName: string, text: string) =>
    [modeName, modeName + '-f32'].map((mode) => {
      const run = spawnSync(exe, [grid, mode], { input: text, encoding: 'utf8' })
      if (run.status !== 0) throw Error(mode + ' ' + run.stderr)
      return run.stdout.trim()
    })
  const sweeps = check(grid, 'installed', plan(poses.slice(heldAt, wingsOut + 1), false))
  const probe = curlDrive(path)
  if (JSON.stringify(probe.drive) !== JSON.stringify(curl)) throw Error('probe drive stale')
  const curlGrid = dir + 'curl.grid'
  const curlHash = dump(probe.path, curlGrid, 224)
  const curlSweeps = check(curlGrid, 'curl', plan(poses.slice(backHold, followAt + 1), true))
  const backMotion = poses
    .slice(landedAt, backHold + 1)
    .concat(poses.slice(followAt + 1, withdrawAt + 1))
  const backSweeps = check(backGrid, 'back', plan(backMotion, true))
  const carrySweeps = check(backGrid, 'carry', plan(poses.slice(withdrawAt, takeStart + 1), true))
  const takeSweeps = check(backGrid, 'take', takePlan(trial))
  const stations = [
    exchangeAt,
    heldAt,
    clampAt,
    rodClear,
    foldedAt,
    raisedAt,
    turnedAt,
    landedAt,
    wingsOut,
    backSeal,
    clearedAt,
    backLift,
    backInsert,
    backExchange,
    backHold,
    crestAt,
    edgeSeal,
    edgeStop,
    reseatAt,
    withdrawAt,
    lockAt,
    splitAt,
    arriveAt,
    surveyAt,
    takeStart,
    unloadAt,
    takeLift,
    takeEnd,
    rejoinAt,
  ]
  const layouts = stations.map((i) => ({
    i,
    parts: poses[i].world.slice(0, summary.parts),
    take: i === exchangeAt || i >= takeStart ? takeRig(drive, sequence[i]) : undefined,
    sideTools:
      i === edgeSeal || i === edgeStop
        ? poses[i].rest.filter((p) => p.id.startsWith('B07-'))
        : undefined,
    carrier:
      i > withdrawAt
        ? poses[i].rest.filter(
            (p) =>
              p.group === 'tray' ||
              p.group.startsWith('finger') ||
              p.group === 'tool2' ||
              p.group === 'y2',
          )
        : undefined,
    // Include the real probe carriage and head in both inspection poses.
    tools:
      i === backInsert || i === backExchange || i === crestAt || i === edgeSeal || i === edgeStop
        ? {
            pose: sequence[i],
            probe: poses[i].rest.filter((p) => p.group === 'handoff'),
          }
        : undefined,
  }))
  const trace = poses.map(({ q, world }, i) => [
    i,
    q.axis,
    q.angle,
    q.receiver,
    q.cart,
    q.tongue,
    q.shoe,
    q.split,
    q.cy,
    q.cz,
    q.grip,
    q.landed,
    q.rearOpen,
    q.rearOut,
    q.front,
    q.drop,
    q.tip,
    q.y,
    q.z,
    q.rod,
    q.ballY,
    q.ballZ,
    q.reverseK,
    q.curlK,
    q.tilt,
    q.sx,
    q.sy,
    q.sz,
    q.sides,
    q.cupAngle,
    q.edgeX,
    q.tipRise,
    q.takeY,
    q.takeZ,
    q.takeOut,
    q.takeGap,
    q.takeHold,
    q.gate,
    ...world.filter((p) => /^turn-\d-pad/.test(p.id)).flatMap((p) => p.center),
  ])
  const csv =
    [
      [
        'node',
        'axisZ',
        'angle_rad',
        'offsetY',
        'trayX',
        'lowerWithdrawn',
        'shoeStroke',
        'splitY',
        'probeCY',
        'probeCZ',
        'grip',
        'landed',
        'rearOpen',
        'rearOut',
        'frontVacuum',
        'drop',
        'upperVacuum',
        'upperY',
        'upperZ',
        'probeHeld',
        'probeY',
        'probeZ',
        'reverseK',
        'curlK',
        'inclination_deg',
        'sideX',
        'sideY',
        'sideZ',
        'sideVacuum',
        'cupTilt_deg',
        'edgeX',
        'tipRise',
        'takeY',
        'takeZ',
        'takeOut',
        'takeGap',
        'takeHold',
        'fault',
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
    carrierLoad: support(),
    survey: survey(sheet.skin(sheet.last)),
    station,
    transport,
    deviation,
    sweeps,
    backSweeps,
    edgeCoverage: [verifyEdge(probe.path, false), verifyEdge(probe.path, true)],
    curlSweeps,
    curlHash,
    curl: curl.hash,
    carrySweeps,
    take,
    takeSweeps,
    closing: exportClosing(sheet, poses[foldedAt], check),
    press: exportNip(trial, spline, sheet, check),
    coverage,
    reverse: rev,
    hash: ref.hash,
    travel: hash(Buffer.from(csv)),
  }
  writeFileSync(dir + 'report.json', JSON.stringify(audit))
  console.log('installed B10', audit)
}
