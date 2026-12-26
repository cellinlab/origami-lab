import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { endianness } from 'node:os'
import { save } from '../round/files.ts'
import { makeTrack } from '../../src/physics/path.ts'
import {
  bend,
  creases,
  gauge,
  junction,
  limit,
  screen,
  sheetAt,
} from '../../src/physics/prefold.ts'
import { bodyMotion, type Sheet } from '../../src/physics/body.ts'
import {
  certificate,
  stop,
  witness,
  startSheet,
  timeOf,
  maxD,
  blend,
} from '../../src/physics/squareStart.ts'

const folder = '.work/prefold'
const n = 64,
  radius = 2,
  strips = 160
assert.equal(endianness(), 'LE')
const results = creases.map(({ start, duration }, i) => {
  const step = i + 2
  // Uniform angle intervals. Include the full 180-degree turnaround once.
  const phase = Array.from({ length: n + 1 }, (_, j) => Math.acos(1 - (2 * j) / n) / Math.PI)
  const times = [
    ...phase.map((v) => start + (duration * v) / 2),
    ...phase
      .slice(0, -1)
      .reverse()
      .map((v) => start + duration * (1 - v / 2)),
  ]
  if (i === 2) times.unshift(...phase.slice(0, -1).map((v) => 3 + v / 4))
  if (i === 3) times.push(...phase.slice(1).map((v) => 4.75 + v / 4))
  assert.equal(times[0], step - 1)
  assert.equal(times.at(-1), step)
  return exportFrames(step, times, (t) => sheetAt(bend(t, radius, gauge, i), strips))
})
function exportFrames(step: number, times: number[], sheet: (t: number) => Sheet) {
  const base = sheet(times[0])
  const track = makeTrack(
    base,
    times.map((t) => {
      const { x, d } = sheet(t)
      return Float64Array.from([...x, ...d].flatMap((v) => v.toArray()))
    }),
    0,
  )
  const paths = save(track, step, folder)
  const hash = createHash('sha256')
  for (const path of paths) hash.update(readFileSync(path))
  return {
    step,
    intervals: times.length - 1,
    boundary: bodyMotion(base, base).skin.length,
    sha256: hash.digest('hex'),
  }
}
const intervals = 24,
  cells = 96
const times = Array.from({ length: intervals + 1 }, (_, j) =>
  timeOf((Math.asin(maxD) * j) / intervals),
)
assert.ok(certificate(stop).within && certificate(stop).clear)
results.push(exportFrames(6, times, (t) => startSheet(t, cells)))
const square = { stop, witness, cells, blend, bounds: certificate(stop) }
const data = {
  square,
  gauge,
  screen,
  radius,
  strips,
  limits: limit(radius),
  crossing: junction(6, radius),
  results,
}
const report = JSON.stringify(data, null, 2) + '\n'
writeFileSync(folder + '/manifest.json', report)
console.log(report)
