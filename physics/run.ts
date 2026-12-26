// Node 24, C++20. Every check re-reads the serialized Float32 playback.
// A clean regression run is distinct from a physical acceptance test.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import assert from 'node:assert/strict'

const args = new Set(process.argv.slice(2))
const solve = args.has('--solve')
const write = args.has('--write')
const strict = args.has('--accept')
const trial = args.has('--sweep')
const requested = [...args].filter((a) => a.startsWith('--mm='))
assert(requested.length <= 1, 'supply one thickness')
const custom = requested.length === 1
if (custom) args.delete(requested[0])
const d = custom ? Number(requested[0].slice(5)) : 0.071
assert(Number.isFinite(d) && d > 0 && d < 0.3, 'thickness must be positive and below 0.3 mm')
assert(!custom || (!write && !strict), 'custom probes only write scratch files')
for (const a of args)
  assert(['--solve', '--write', '--accept', '--sweep'].includes(a), 'unknown ' + a)
assert(!write || solve, 'Use --solve --write to explicitly replace the experimental animation')
assert(endianness() === 'LE', 'Native solver expects little-endian data')
const work = custom ? '.work/probe-' + d : '.work/physics'
mkdirSync(work, { recursive: true })
const published = 'public/physics/crane-071.bin'
const manifest = 'src/physics/report.json'
const raw = work + '/raw.bin',
  guide = work + '/guide.bin'
const animation = solve ? work + '/playback.bin' : published
const warn = 0.02
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
function exec(cmd: string, argv: string[], capture = false, allowed = [0]) {
  const p = spawnSync(cmd, argv, {
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  })
  if (p.error) throw p.error
  if (p.status === null || !allowed.includes(p.status))
    throw Error(cmd + ' failed ' + (p.signal || p.status))
  return p
}
function build(name: string) {
  const bin = work + '/' + name
  exec(process.env.CXX || 'c++', [
    '-std=c++20',
    '-O3',
    '-Wall',
    '-Wextra',
    '-Werror',
    'physics/' + name + '.cpp',
    '-o',
    bin,
  ])
  return bin
}
exec(build('tests'), [])
const check = build('check')
for (const [file, mode] of [
  [raw, 'manual'],
  [guide, 'assisted'],
])
  exec(process.execPath, ['physics/reference.ts', file, '0.08', mode])
if (solve) exec(build('solve'), [guide, animation, String(d)], true)
type RecordRow = {
  step: number
  intervals: number
  vf: number
  ee: number
  hingeUnresolved: number
  bendFlags: number
  hits: number
  uncertain: number
  compressionBound: number
  extensionBound: number
  samplePeak: number
  sampleFace: number
  sampleTime: number
  maxDeviationMm: number
  newEntry: number
}
function scan(control: boolean, depth: number) {
  const res = exec(
    check,
    [control ? raw : guide, control ? 'reference' : animation, String(depth)],
    true,
    [0, 1],
  )
  const rows: RecordRow[] = JSON.parse(res.stdout)
  assert.equal(rows.length, 17)
  rows.forEach((r, i) => {
    assert(r.step === i + 2 && r.intervals > 0 && Object.values(r).every(Number.isFinite))
    assert(r.samplePeak <= Math.max(r.compressionBound, r.extensionBound) + 1e-9)
  })
  const count = rows.reduce((s, r) => s + r.hits + r.uncertain + Math.max(0, r.hingeUnresolved), 0)
  assert.equal(res.status, Number(count > 0))
  console.log(
    control ? 'Manual reference' : 'Packed path',
    depth,
    'mm, intervals with feature contacts (including uncertain)',
    count,
  )
  return rows
}
const manual = scan(true, d)
for (const i of [9, 17])
  assert(manual[i - 2].hits > 0 && manual[i - 2].newEntry > i - 1, 'lost negative control')
const adjusted = scan(false, d)
const model = {
  thicknessMm: d,
  warn,
  sha256: sha(animation),
  guideHash: sha(guide),
  controlHash: sha(raw),
  manual,
  adjusted,
}
writeFileSync(work + '/report.json', JSON.stringify(model, null, 2) + '\n')
console.table(
  adjusted.map((r) => ({
    step: r.step,
    CCD: r.hits + r.uncertain + r.hingeUnresolved,
    bendFlags: r.bendFlags,
    compressionPct: +(r.compressionBound * 100).toFixed(3),
    extensionPct: +(r.extensionBound * 100).toFixed(3),
    maxDeviationMm: +r.maxDeviationMm.toFixed(3),
  })),
)
assert(
  adjusted.every((r) => !r.hits && !r.uncertain && !r.hingeUnresolved),
  'contacts or undecided intervals',
)
assert(
  adjusted.slice(0, 9).every((r) => r.bendFlags === 0),
  'lost clearance through the bird base',
)
if (trial)
  for (const mm of [0.066, 0.072, 0.075, 0.08]) {
    const rows = scan(false, mm)
    writeFileSync(work + '/sweep-' + mm + '.json', JSON.stringify(rows, null, 2) + '\n')
  }
if (write) {
  copyFileSync(animation, published)
  copyFileSync(work + '/report.json', manifest)
} else if (!solve && !custom) {
  const saved = JSON.parse(readFileSync(manifest, 'utf8'))
  assert.equal(saved.thicknessMm, d)
  assert.equal(saved.warn, warn)
  assert.equal(saved.sha256, model.sha256, 'Playback changed')
  assert.equal(saved.guideHash, model.guideHash, 'Assisted guide changed')
  assert.equal(saved.controlHash, model.controlHash, 'Manual control changed')
  for (const key of ['adjusted', 'manual'] as const)
    for (const [i, row] of model[key].entries()) {
      for (const [field, v] of Object.entries(row)) {
        // Narrow phase degeneracies on the already intersecting control may
        // be classified differently by compilers. Check its first new event.
        if (key === 'manual' && field !== 'newEntry') continue
        assert(Math.abs(saved[key][i][field] - v) < 1e-6, 'Stale ' + key + ' ' + i + ' ' + field)
      }
    }
}
const warned = adjusted.filter((r) => Math.max(r.compressionBound, r.extensionBound) > warn)
console.warn('Strain flags (>2%, diagnostic only):', warned.map((r) => r.step).join(', ') || 'none')
console.warn(
  'PHYSICAL RELEASE ON HOLD: bend radius, contact friction, material response and real folds uncalibrated.',
)
const cutFailures: number[] = []
if (!solve && !custom) {
  const { readTrajectory } = await import('../src/physics/playback.ts')
  const { crane } = await import('../src/models/crane/index.ts')
  const { probe, section } = await import('../src/physics/section.ts')
  const { localFit } = await import('../src/physics/ribbon.ts')
  const { pose } = await readTrajectory(Uint8Array.from(readFileSync(published)).buffer, crane)
  const lab = { ...crane, simulate: pose }
  for (const t of [9, 17]) {
    const cut = probe(lab, t)
    assert(cut, 'missing packet')
    const hinge = section(lab, pose(t), cut)
    assert(hinge, 'section edge missing')
    const patch = localFit(cut, hinge.theta, d / (2 * warn), d)
    const turn = localFit(cut, Math.PI, d / (2 * warn), d)
    console.log(
      'Step',
      t,
      cut.stack.length,
      'plies, closest mm',
      cut.worst.delta,
      'short gaps',
      cut.short.length,
      'panel midpoint / witness / required per side (mm)',
      patch.middle.at(-1),
      patch.available.at(-1),
      patch.required.at(-1),
      'axis fraction at trial radius',
      patch.fraction,
      'witness radius limit at 180 degrees (mm)',
      turn.maxRadius,
    )
    if (cut.short.length) cutFailures.push(t)
  }
}
const releaseBlocks = [
  ...(warned.length ? ['excessive strain'] : []),
  ...(adjusted.some((r) => r.bendFlags) ? ['insufficient local bend clearance'] : []),
  ...(cutFailures.length
    ? ['sharp-fold section deficits (steps ' + cutFailures.join(', ') + ')']
    : []),
  'physical calibration missing',
]
if (strict && releaseBlocks.length) {
  console.error('Release blocked:', releaseBlocks.join(', '))
  process.exitCode = 1
}
