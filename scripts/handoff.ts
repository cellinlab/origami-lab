import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { gunzipSync } from 'node:zlib'
import { decodePetal, retained } from '../src/physics/petal.ts'
import { decodeKami } from '../src/physics/kami.ts'
import kami from '../src/physics/kami.json' with { type: 'json' }
import src from '../src/physics/relieve.json' with { type: 'json' }
import { cell, program, fixture, lips, cupMargin, sag } from '../src/line/handoff.ts'
import { crossing } from '../src/line/check.ts'
import { dump } from '../physics/petal/grid.ts'
function load(n: string, hash: string) {
  const data = readFileSync('public/physics/' + n + '.bin')
  if (createHash('sha256').update(data).digest('hex') !== hash) throw Error('stale input')
  return Uint8Array.from(gunzipSync(data)).buffer
}
const sheet = decodeKami(
  decodePetal(
    retained(load('petal', src.hash), load('retained', src.tail)),
    load('gather', src.gather),
    load('relieve', src.relief),
  ),
  load('kami', kami.hash),
)
const { nodes, marks } = program(sheet)
const folder = '.work/handoff'
mkdirSync(folder, { recursive: true })
const mesh = existsSync('.work/petal/kami.grid') ? '.work/petal/kami.grid' : folder + '/kami.grid'
if (!existsSync(mesh)) dump(sheet, mesh, fixture.samples)
const states = nodes.map(cell)
const edges = nodes.map((q) => lips(sheet, q))
let pairs = 0,
  minCup = Infinity
for (let i = 1; i < states.length; i++) {
  const a = states[i - 1],
    b = states[i]
  for (let j = 0; j < a.length; j++)
    for (let k = 0; k < j; k++) {
      if (a[j].id === 'handoff-tip' && a[k].id === 'tool1-cup') {
        minCup = Math.min(
          minCup,
          cupMargin(nodes[i - 1], nodes[i], edges[i - 1].upper, edges[i].upper),
        )
        if (!(minCup > 0)) throw Error('bellows strike at ' + i + ': ' + minCup)
      } else if (crossing(a[j], a[k], b[j], b[k])) throw Error([i, a[j].id, a[k].id].join(' '))
      pairs++
    }
}
const deform = edges.map(({ upper, lower }, i) => {
  const q = nodes[i]
  const top = nodes[Math.min(i, marks[4])]
  const upperStroke = upper.map((p) => 8 - (q.y - p.y) * top.ny - (q.z + 8 - p.z) * top.nz)
  const lowerStroke = lower.map((p) => 8.8 - (p.z - fixture.lowerSeat))
  return [
    Math.min(...upperStroke),
    Math.max(...upperStroke),
    Math.min(...lowerStroke),
    Math.max(...lowerStroke),
  ]
})
const stroke = deform[0].map((_, j) =>
  Math[j % 2 === 0 ? 'min' : 'max'](
    ...(j < 2 ? deform.slice(marks[1], marks[4] + 1) : deform).map((t) => t[j]),
  ),
)
if (stroke.some((s) => !(s > 0 && s < 2))) throw Error('lip travel ' + stroke)
console.log(
  marks,
  'parts',
  states[0].length,
  'pairs',
  pairs,
  'cup gap',
  minCup,
  'compression',
  stroke,
  'deflection',
  sag(0.1),
)
const axis = nodes.slice(marks[5] + 1, marks[7] + 1).flatMap((b, i) => {
  const a = nodes[i + marks[5]]
  const dy = b.back.y - a.back.y,
    dz = b.back.z - a.back.z
  return [a, b].map((p) => (p.ny * dy + p.nz * dz) / Math.hypot(dy, dz))
})
const forward = Math.min(...axis)
if (!(forward > 0)) throw Error('probe would need to pull')
console.log('minimum normalized forward projection', forward)
{
  const hash = createHash('sha256')
  const { createReadStream } = await import('node:fs')
  for await (const chunk of createReadStream(mesh)) hash.update(chunk)
  if (hash.digest('hex') !== kami.gridHash) throw Error('mesh hash')
  if (
    fixture.length !== 256 ||
    fixture.sleeve !== 10 ||
    fixture.reach !== 120 ||
    fixture.shaft !== 2 ||
    fixture.lowerSeat !== 24.5 ||
    fixture.lowerY !== -32 ||
    fixture.core >= 3.18 ||
    fixture.padRadius >= 3.5
  )
    throw Error('update the sweep envelopes')
  const boxes = [
    'rod 2 -2.1 -120 -2.1 2.1 0 2.1',
    'tube 2 -5.1 -244 -5.1 5.1 -120 5.1',
    'post 0 -6.1 -38.1 0 6.1 -25.9 24.6',
    'stem 1 -3.1 -3.1 7.9 3.1 3.1 25',
    'mount 1 -21.1 -14.1 18.9 21.1 16.1 240',
    'lowerstem 0 -4 -36 24.5 4 -28 29',
  ]
  const input =
    [
      [nodes.length, fixture.datum, fixture.uv, 3.18, 3.5, boxes.length].join(' '),
      ...boxes,
      ...nodes.map((v) => [v.k, v.y, v.z, v.ballY, v.ballZ].join(' ')),
    ].join('\n') + '\n'
  execFileSync('c++', [
    '-std=c++20',
    '-O3',
    '-ffp-contract=off',
    'physics/line/sweep.cpp',
    '-o',
    folder + '/sweep',
  ])
  console.log(execFileSync(folder + '/sweep', [mesh], { input, encoding: 'utf8' }))
  // Negative control: a rigid 30x28 column extended to the suction lip
  // obstructs the lower page even though the small compliant seal fits.
  const invalid = input.replace(boxes[2], 'post 0 -15 -46 0 15 -18 32.6')
  const fail = spawnSync(folder + '/sweep', [mesh], { input: invalid, encoding: 'utf8' })
  if (fail.status !== 1 || !fail.stderr.includes('possible strike post'))
    throw Error('negative control')
  console.log('Rejected tall rigid stand:', fail.stderr.trim())
}
writeFileSync(
  folder + '/motion.json',
  JSON.stringify({
    fixture,
    nodes,
    marks,
    pairs,
    minCup,
    stroke,
    forward,
    layout: states[marks[4]],
    gridHash: kami.gridHash,
  }),
)
