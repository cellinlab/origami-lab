// Reconstruct exactly the two streams used in the browser. World positions
// drive collision queries. The material stream drives the metric audit.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { endianness } from 'node:os'
import assert from 'node:assert/strict'
import { crane } from '../../src/models/crane/index.ts'
import { readRolling, traceMark } from '../../src/physics/rolling.ts'
import { witness } from '../../src/physics/interior.ts'
import { fullSection } from '../../src/physics/prisms.ts'
import { solidSection, sectionMap } from '../../src/physics/solids.ts'
import { probe } from '../../src/physics/section.ts'
import source from '../../src/physics/report.json' with { type: 'json' }

const dir = '.work/rolling'
const guide = dir + '/guide.bin'
const world = dir + '/playback.bin'
const uv = dir + '/paper.bin'
const output = 'src/physics/rolling.json'
const hash = (x: Buffer) => createHash('sha256').update(x).digest('hex')
const flags = process.argv.slice(2)
for (const a of flags) assert(['--write', '--sweep', '--candidate', '--accept'].includes(a))
const candidate = flags.includes('--candidate')
assert(!(flags.includes('--accept') && flags.includes('--write')))
assert(!candidate || (!flags.includes('--accept') && !flags.includes('--write')))
assert.equal(endianness(), 'LE')
mkdirSync(dir, { recursive: true })
execFileSync(process.execPath, ['physics/reference.ts', guide, '0.08', 'assisted'])
const ref = readFileSync(guide)
assert.equal(hash(ref), source.guideHash)
const route = readFileSync('public/physics/crane-071.bin')
const part = readFileSync(candidate ? dir + '/rolling.bin' : 'public/physics/rolling-071.bin')
assert.equal(hash(route), source.sha256)
const n = ref.readUInt32LE(),
  frames = ref.readUInt32LE(8),
  stride = 8 + 12 * n
assert.equal(route.length, stride * frames)
let off = 0
const paper: Buffer[] = []
for (let i = 0; i < frames; i++) {
  assert(off + 28 * n <= part.length)
  part.copy(route, i * stride + 8, off, off + 12 * n)
  paper.push(part.subarray(off + 12 * n, off + 28 * n))
  off += 28 * n
}
assert.equal(off, part.length)
writeFileSync(world, route)
writeFileSync(uv, Buffer.concat(paper))
function build(file: string, name: string) {
  const bin = dir + '/' + name
  execFileSync(process.env.CXX || 'c++', [
    '-std=c++20',
    '-Wall',
    '-Wextra',
    '-Werror',
    '-O3',
    file,
    '-o',
    bin,
  ])
  return bin
}
const metric = build('physics/rolling/metric.cpp', 'metric')
const check = build('physics/check.cpp', 'check')
const incident = build('physics/rolling/adjacent.cpp', 'adjacent')
type Pairs = {
  tested: number
  shortRim: number
  unknown: number
  beyond: number
  far: number
  time: number
  gap: number
  faces: number[]
}
type Local = { step: number; radius: number; corner: Pairs; hinge: Pairs }
function cutCheck(radius: number): Local[] {
  const results: Local[] = JSON.parse(
    execFileSync(incident, [guide, world, String(source.thicknessMm), String(radius)], {
      encoding: 'utf8',
    }),
  )
  writeFileSync(dir + '/cut-' + radius + '.json', JSON.stringify(results, null, 2) + '\n')
  return results
}
const rims = cutCheck(3)
const outer = cutCheck(10)
assert(
  outer.every(
    ({ corner, hinge }) => !(corner.shortRim + corner.unknown + hinge.shortRim + hinge.unknown),
  ),
  'clearance failed outside 10 mm',
)

function scan(d: number) {
  let raw: string
  try {
    raw = execFileSync(check, [guide, world, String(d)], { encoding: 'utf8' })
  } catch (err) {
    const e = err as { status: number; stdout: string }
    if (e.status !== 1) throw err
    raw = e.stdout
  }
  return JSON.parse(raw) as typeof source.adjusted
}
type Metric = {
  step: number
  compressionBound: number
  extensionBound: number
  minAreaMm2: number
  maxGridShiftMm: number
  maxGridStepMm: number
  samplePeak: number
  sampleTime: number
  sampleFace: number
}
const bounds: Metric[] = JSON.parse(execFileSync(metric, [guide, world, uv], { encoding: 'utf8' }))
const adjusted = scan(source.thicknessMm).map((row, i) => {
  // check.cpp's fixed-grid strain and offset are not physical observables
  // for moving nodes. Retain its contact diagnostics only.
  const { step, intervals, bendFlags, hingeUnresolved, vf, ee, hits, uncertain, knotGapMm } = row
  assert.equal(step, bounds[i].step)
  const { corner, hinge } = rims[i]
  assert.equal(step, rims[i].step)
  return {
    intervals,
    bendFlags,
    hingeUnresolved,
    vf,
    ee,
    hits,
    uncertain,
    knotGapMm,
    cornerBeyond: corner.beyond,
    hingeBeyond: hinge.beyond,
    rimFlags: corner.shortRim + hinge.shortRim,
    rimUnknown: corner.unknown + hinge.unknown,
    ...bounds[i],
  }
})
const model = {
  thicknessMm: source.thicknessMm,
  warn: source.warn,
  sha256: hash(part),
  seedHash: source.sha256,
  guideHash: source.guideHash,
  worldHash: hash(route),
  adjusted,
}
writeFileSync(dir + '/report.json', JSON.stringify(model, null, 2) + '\n')
console.table(
  adjusted.map((r) => ({
    step: r.step,
    contacts: r.hits + r.uncertain + r.hingeUnresolved,
    hinge: r.bendFlags,
    cornerBeyond3: r.cornerBeyond,
    hingeBeyond3: r.hingeBeyond,
    compression: +(r.compressionBound * 100).toFixed(4),
    stretch: +(r.extensionBound * 100).toFixed(4),
    shiftMm: +r.maxGridShiftMm.toFixed(3),
    area: +r.minAreaMm2.toFixed(3),
  })),
)
if (flags.includes('--sweep')) {
  for (const radius of [1, 5, 10, 15]) {
    const list = radius === 10 ? outer : cutCheck(radius)
    console.table(
      list
        .filter((r) => [9, 17].includes(r.step))
        .map((r) => ({
          radius,
          step: r.step,
          corner: r.corner.beyond,
          hinge: r.hinge.beyond,
          unknown: r.corner.unknown + r.hinge.unknown,
        })),
    )
  }
}
if (flags.includes('--sweep'))
  for (const d of [0.066, 0.072, 0.075, 0.08]) {
    const rows = scan(d).map(({ step, hits, uncertain, bendFlags, hingeUnresolved }) => ({
      step,
      hits,
      uncertain,
      bendFlags,
      hingeUnresolved,
    }))
    writeFileSync(dir + '/sweep-' + d + '.json', JSON.stringify(rows, null, 2) + '\n')
    console.log(
      d,
      'mm, steps with contact or insufficient hinge clearance:',
      rows.filter((r) => r.hits + r.uncertain + r.bendFlags + r.hingeUnresolved).map((r) => r.step),
    )
  }
assert(
  adjusted.every(
    (r) => !r.hits && !r.uncertain && !r.bendFlags && !r.hingeUnresolved && r.minAreaMm2 > 0,
  ),
)
assert(
  adjusted.every((r) => Math.max(r.compressionBound, r.extensionBound) < source.warn),
  'strain screen',
)
if (flags.includes('--write')) writeFileSync(output, JSON.stringify(model, null, 2) + '\n')
else if (!candidate) {
  const saved: typeof model = JSON.parse(readFileSync(output, 'utf8'))
  for (const key of [
    'sha256',
    'seedHash',
    'worldHash',
    'guideHash',
    'warn',
    'thicknessMm',
  ] as const)
    assert.equal(saved[key], model[key])
  for (const [i, row] of adjusted.entries())
    for (const [key, v] of Object.entries(row)) {
      const old = saved.adjusted[i][key as keyof typeof row]
      assert(Math.abs(v - old) < 1e-6, 'stale metric ' + i + ' ' + key)
    }
}
// Test the two historical rays through the public decoder, including the
// map back to the same material marks. These are witnesses, not a proof.
if (!candidate && !flags.includes('--write')) {
  const raw = (name: string) =>
    Uint8Array.from(readFileSync('public/physics/' + name + '-071.bin')).buffer
  const { pose, fixed, grid } = await readRolling(raw('crane'), raw('rolling'), crane)
  const solids = adjusted.map(({ step }) => {
    const { deep, wide, maxInset, top, sample, independent } = fullSection(
      pose(step),
      source.thicknessMm,
    )
    assert.equal(independent, 0, 'nonincident solid intersection')
    if (deep) assert(sample, 'unconfirmed solid intersection at ' + step)
    return {
      step,
      deep,
      wide,
      maxInset,
      example: top ? [top.i, top.j] : null,
      xyz: sample?.toArray(),
    }
  })
  writeFileSync(dir + '/solids.json', JSON.stringify(solids, null, 2) + '\n')
  console.table(solids.map(({ step, deep, wide, maxInset }) => ({ step, deep, wide, maxInset })))
  const checks = [9, 17].map((step) => {
    const before = probe({ ...crane, simulate: fixed }, step)
    const now = probe({ ...crane, simulate: pose, grid }, step)
    assert(before && now, 'missing section ' + step)
    const [a, b] = [before.worst.a, before.worst.b].map((p) =>
      traceMark(p.uv, grid(step), pose(step)),
    )
    const d = source.thicknessMm,
      { x, y } = now
    const map = sectionMap(pose(step), x, y, d)
    const central = solidSection(pose(step), x, y, d).closest
    assert(central, 'no measurable pair')
    return {
      previousOverlap: witness({ ...crane, simulate: pose, grid }, step, d)?.overlap,
      volumeOverlap: !!solids[step - 2].xyz,
      netZmm: central.gap,
      nearby: map.hit,
      other: map.other,
      covered: map.covered,
      step,
      layers: now.stack.length,
      short: now.short.length,
      minZmm: now.worst.delta,
      marksMm: a.distanceTo(b),
      sharedNodes: now.worst.edge.join('-'),
    }
  })
  console.table(checks)
  if (flags.includes('--accept')) {
    for (const row of solids)
      if (row.maxInset > 0)
        console.error(
          'Step',
          row.step,
          'sharp prism overlap, max in-plane inset (mm)',
          row.maxInset,
        )
    for (const row of adjusted)
      if (row.rimFlags || row.rimUnknown)
        console.error(
          'Step',
          row.step,
          'adjacent CCD outside 3 mm: confirmed',
          row.cornerBeyond + row.hingeBeyond,
          'flagged cuts',
          row.rimFlags,
          'uncertain',
          row.rimUnknown,
        )
    for (const row of checks)
      if (row.short || row.nearby || row.volumeOverlap)
        console.error(
          'Unresolved thickened section at step',
          row.step,
          row.nearby,
          'overlapping rays, interior overlap:',
          row.volumeOverlap,
        )
    // No point sampling, even if clear, can replace these missing checks.
    console.error(
      'Release blocked: exact folded volume, material response, crease migration and physical calibration unresolved.',
    )
    process.exitCode = 1
  }
}
