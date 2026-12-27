// Continuous sweep of the installed B09 against the lift grid from formSolid.
// This is in addition to the common rigid-box and moving-contact checks.
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {
  installedProbe as f,
  probeRig,
  rodHome,
  probeDeflection,
  fixture,
} from '../src/line/probe.ts'
import {
  sequence,
  sealAt,
  exchangeAt,
  heldAt,
  rodClear,
  liftAt,
  open,
} from '../src/line/preform.ts'
import { d } from '../src/line/cycle.ts'
import ref from '../src/line/preform.json' with { type: 'json' }

export function sweepProbe() {
  const home = '.work/line/B07-'
  const grid = '.work/line/B07.grid.lift'
  const report = JSON.parse(readFileSync(home + 'solid.json', 'utf8'))
  if (
    report.hash !== ref.hash ||
    report.reports[1].sha256 !== createHash('sha256').update(readFileSync(grid)).digest('hex')
  )
    throw Error('run node scripts/formSolid.ts for this exact trajectory')
  if (
    f.length !== 256 ||
    f.sleeve !== 12 ||
    f.reach !== 50 ||
    f.shaft !== 2 ||
    f.core >= 3.18 ||
    f.padRadius >= 3.5 ||
    f.nose !== 3.2
  )
    throw Error('check probe envelopes')
  const boxes = ['rod 2 -2.1 -50 -2.1 2.1 0 2.1', 'tube 2 -6.1 -244 -6.1 6.1 -50 6.1']
  const nodes = sequence.slice(sealAt, rodClear + 1)
  const input = (dz: number) =>
    [
      [nodes.length, f.datum, f.uv, 3.18, 3.5, boxes.length].join(' '),
      ...boxes,
      ...nodes.map((v, i) =>
        [
          v.k - open,
          v.y,
          v.z - d.deck,
          v.ballY,
          v.ballZ - d.deck + (i + sealAt === exchangeAt ? dz : 0),
        ].join(' '),
      ),
    ].join('\n') + '\n'
  const exe = home + 'probe'
  execFileSync('c++', [
    '-std=c++20',
    '-O3',
    '-ffp-contract=off',
    'physics/line/sweep.cpp',
    '-o',
    exe,
  ])
  const run = (dz: number) =>
    spawnSync(exe, [grid, '--line'], { input: input(dz), encoding: 'utf8' })
  const ok = run(0)
  if (ok.status !== 0) throw Error('rod sweep ' + ok.stderr)
  const high = run(1)
  if (high.status !== 1 || !high.stderr.includes('tip unresolved'))
    throw Error('1 mm overtravel not rejected: ' + high.stderr)
  const contact = sequence.slice(exchangeAt, heldAt + 1)
  const track = probeRig(rodHome).find((p) => p.id === 'handoff-track')!
  const ends = sequence.map(
    (p) => track.size[1] / 2 - 16 - Math.abs(p.ballY - f.length - track.center[1]),
  )
  const deflection = probeDeflection(),
    baseline = probeDeflection(0.1, { ...f, sleeve: fixture.sleeve, reach: fixture.reach })
  if (!(deflection.total < 0.02 && deflection.total < baseline.total))
    throw Error('installed probe compliance')
  return {
    first: sealAt,
    liftAt,
    exchangeAt,
    heldAt,
    intervals: nodes.length - 1,
    sweep: ok.stdout.trim(),
    overtravel: high.stderr.trim(),
    baseline,
    deflection,
    railMargin: Math.min(...ends),
    stroke: Math.max(...sequence.map((p) => p.ballY)) - rodHome.ballY,
    height: Math.max(...contact.map((p) => p.ballZ)),
  }
}
