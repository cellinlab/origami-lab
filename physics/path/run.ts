import { strict as assert } from 'node:assert'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { gunzipSync } from 'node:zlib'
import { refine, type Plan } from '../../src/physics/round.ts'
import plans from '../../src/physics/patches.json' with { type: 'json' }
import { save } from '../round/files.ts'
import { creaseCheck, heading } from './witness.ts'
import { volumeStrain } from '../body/bulk.ts'
import { layerScanner } from '../body/layers.ts'
import { decode, type Step } from '../../src/physics/body.ts'
import { follow, trajectory, unpack } from '../../src/physics/path.ts'
import { triangles } from '../../src/models/crane/pattern.ts'
import { simulate, assisted } from '../../src/models/crane/fold.ts'
import specimens from '../../src/physics/body.json' with { type: 'json' }

import { correct } from '../../src/physics/beak.ts'
import { progress } from '../beak/check.ts'
import { wedgeCheck } from '../round/wedge.ts'
import { adjust } from '../../src/physics/fan.ts'
import { directors } from '../../src/physics/directors.ts'
import { fibers } from '../../src/physics/fibers.ts'
const fitted = process.argv.includes('--directors')
const joined = fitted || process.argv.includes('--join')
const fan = joined || process.argv.includes('--fan')
const beak = process.argv.includes('--beak')
const rounded = fan || beak || process.argv.includes('--round')
const flags = process.argv
  .slice(2)
  .filter(
    (s) =>
      s !== '--round' && s !== '--beak' && s !== '--fan' && s !== '--join' && s !== '--directors',
  )
assert(!rounded || !flags.includes('--candidate'))
assert(flags.every((f) => ['--record', '--accept', '--candidate'].includes(f)) && flags.length <= 1)
assert.equal(endianness(), 'LE')
const root = fitted
  ? '.work/directors'
  : joined
    ? '.work/join'
    : fan
      ? '.work/fan'
      : beak
        ? '.work/beak'
        : rounded
          ? '.work/round'
          : '.work/path'
const file = fitted
  ? 'src/physics/directors.json'
  : joined
    ? 'src/physics/join.json'
    : fan
      ? 'src/physics/fan.json'
      : beak
        ? 'src/physics/beak.json'
        : rounded
          ? 'src/physics/rounds.json'
          : 'src/physics/paths.json'
const audit = root + '/sweep'
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
mkdirSync(root, { recursive: true })
execFileSync(process.env.CXX || 'c++', [
  '-std=c++20',
  '-O3',
  '-DNDEBUG',
  '-Iphysics',
  'physics/body/audit.cpp',
  '-o',
  audit,
])
type Audit = {
  tested: number
  failed: number
  uncertain: number
  hinges: number
  inverted: number
  gauge: number[]
  director: number
  skin: number[]
  jacobian: number[]
  strain: number[]
  tetrahedra: number
  boundary: number
}
async function inspect(step: Step) {
  const ref = readFileSync('public/physics/body-' + step + '-b.bin')
  assert.equal(hash(ref), specimens.find((s) => s.step === step)!.hash[1])
  const dir = root + '/' + step
  const bytes = readFileSync(
    flags.includes('--candidate') ? dir + '/packed.bin' : 'public/physics/path-' + step + '.bin',
  )
  const base = decode(Uint8Array.from(ref).buffer)
  const source = unpack(Uint8Array.from(gunzipSync(bytes)).buffer, base, step)
  const plan = plans[step] as Plan
  const patch = beak || (fan && step === 17) ? readFileSync('public/physics/beak.bin') : undefined
  const raw = patch ? correct(source, Uint8Array.from(gunzipSync(patch)).buffer) : source
  const edit = fan
    ? readFileSync((joined ? 'public/physics/join-' : 'public/physics/fan-') + step + '.bin')
    : undefined
  const input = edit ? adjust(raw, step, Uint8Array.from(gunzipSync(edit)).buffer) : raw
  const prior = rounded ? refine(input, plan) : source
  const layer = fitted ? readFileSync('public/physics/directors-' + step + '.bin') : undefined
  const track = layer ? directors(prior, step, Uint8Array.from(gunzipSync(layer)).buffer) : prior
  const b = track.frame(track.pivot)
  const { count, pivot, series, frame } = track
  const motion = trajectory(track)
  const target = (t: number) => simulate(t, true, assisted)
  const tip = step === 9 ? 64 : 30
  const goal = target(step)[tip]
  const near = (k: number, step: number) => frame(k).x[tip].distanceTo(target(step)[tip])
  const errors = {
    start: near(0, step - 1),
    previous: near(pivot, step),
    end: near(count - 1, step),
  }
  const probe = layerScanner(b, step)
  const folder = dir + '/decoded'
  mkdirSync(folder, { recursive: true })
  const files = rounded
    ? save(track, step, root)
    : series.map((floats, k) => {
        const data = Buffer.from(ref)
        Buffer.from(floats.buffer).copy(data, ref.length - floats.byteLength)
        if (k === pivot) assert.deepEqual(data, ref)
        const name = folder + '/' + k + '.bin'
        writeFileSync(name, data)
        return name
      })
  const sweep: Audit[] = []
  async function worker(first: number, last: number) {
    const res = await promisify(execFile)(audit, files.slice(first, last + 1), { encoding: 'utf8' })
    const rows = res.stdout
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s) as Audit)
    assert.equal(rows.length, last - first + 1)
    // The stationary check at each chunk boundary is additional.
    for (let i = 1; i < rows.length; i++) sweep[first + i - 1] = rows[i]
  }
  const workers = beak ? 10 : rounded ? 6 : 3
  const width = Math.ceil((count - 1) / workers)
  const running = Array.from({ length: workers }, (_, i) => i * width)
    .filter((i) => i < count - 1)
    .map((i) => worker(i, Math.min(i + width, count - 1)))
  const checkCrease = creaseCheck(b)
  const crease = checkCrease(frame(0), 0)
  const layers = [],
    fixed = []
  const bulk = { min: 1, max: 1, high: 0, peakFrame: 0, peakTet: 0 }
  const cutoffs = [0.02, 0.1, 0.25]
  const risk = { before: cutoffs.map(() => 0), after: cutoffs.map(() => 0) }
  const high: number[][] = []
  // Sum whole reference tetrahedra whenever they could exceed a limit
  // at any time during the interval. A conservative volume upper bound.
  const exposure = (left: typeof b, right: typeof b, peak: number[]) => {
    const over = cutoffs.map(() => 0)
    const r = volumeStrain(left, right, (size, min, max) => {
      const strain = Math.max(1 - min, max - 1)
      for (let j = 0; j < cutoffs.length; j++) if (strain > cutoffs[j]) over[j] += size
    })
    for (let j = 0; j < cutoffs.length; j++) peak[j] = Math.max(peak[j], over[j])
    return r
  }
  let a = frame(0)
  for (let k = 0; k < count; k++) {
    const z = frame(k)
    if (k) {
      checkCrease(z, k)
      const r = rounded ? exposure(a, z, risk.after) : volumeStrain(a, z)
      if (rounded) {
        const old = exposure(source.frame(k - 1), source.frame(k), risk.before)
        if (k === 1) high.push([old.high[0], r.high[0]])
        high.push([old.high[1], r.high[1]])
      }
      bulk.min = Math.min(bulk.min, r.min)
      if (r.max > bulk.max) {
        const side = r.peaks[1] > r.peaks[0] ? 1 : 0
        bulk.max = r.max
        bulk.peakFrame = k - 1 + side
        bulk.peakTet = r.corners[side]
      }
      bulk.high = Math.max(bulk.high, ...r.high)
    }
    layers.push(probe(z.x, k, follow(track, step, k / (count - 1))))
    if (step === 17) fixed.push(probe(z.x, k))
    a = z
  }
  await Promise.all(running)
  assert.equal(sweep.length, count - 1)
  const summary = {
    tested: 0,
    failed: 0,
    uncertain: 0,
    hinges: 0,
    inverted: 0,
    tetrahedra: sweep[0].tetrahedra,
    boundary: motion.skin.length,
    gauge: [1, 0],
    skin: [1, 1],
    jacobian: [1, 1],
    director: 0,
    strain: [0, 0],
  }
  for (const row of sweep) {
    assert(row.boundary === motion.skin.length && row.tetrahedra === summary.tetrahedra)
    for (const k of ['tested', 'failed', 'uncertain', 'hinges', 'inverted'] as const)
      summary[k] += row[k]
    for (const k of ['gauge', 'skin', 'jacobian'] as const) {
      summary[k][0] = Math.min(summary[k][0], row[k][0])
      summary[k][1] = Math.max(summary[k][1], row[k][1])
    }
    summary.director = Math.max(summary.director, row.director)
    for (const k of [0, 1]) summary.strain[k] = Math.max(summary.strain[k], row.strain[k])
  }
  const wrong = layers.filter((l) => l.wrong > 0)
  const sample = {
    fixedEnd: fixed.at(-1) ?? layers[count - 1],
    fixedWrong: fixed.filter((l) => l.wrong > 0).length,
    start: layers[0],
    previous: layers[pivot],
    end: layers[count - 1],
    wrong: wrong.length,
    first: wrong[0]?.t ?? -1,
  }
  writeFileSync(dir + '/detail.json', JSON.stringify({ layers, sweep, fixed }))
  assert(crease.minimum <= crease.measured + 1e-9)
  const headings =
    step === 17
      ? [0, pivot, count - 1]
          .map((k) => heading(b.faces, b.u, frame(k).x))
          .concat(
            [step - 1, step].map((t) =>
              heading(
                triangles.map(({ ids }) => ids as [number, number, number]),
                target(1),
                target(t),
              ),
            ),
          )
      : []
  const wedge = patch || edit ? wedgeCheck(track) : undefined
  const correction = patch
    ? {
        hash: hash(patch),
        before: progress(refine(source, plan), goal),
        after: progress(track, goal),
        wedge: wedge!,
      }
    : undefined
  if (correction) assert(correction.after.turnMin > 0 && correction.after.approachMin > 0)
  if (wedge) {
    assert(wedge.jacobian[0] > 0)
    assert(wedge.peak >= summary.director / 0.071 - 1e-9)
    assert.equal(
      summary.failed + summary.uncertain + summary.hinges + summary.inverted + sample.wrong,
      0,
    )
    assert(summary.gauge[0] >= 0.071 && Math.max(...summary.strain) < 0.02)
  }
  const row = {
    step,
    count,
    pivot,
    crease,
    headings,
    hash: hash(bytes),
    ...(layer ? { directors: { hash: hash(layer), points: fibers(series, b.count) } } : {}),
    ...(correction ? { beak: correction } : {}),
    ...(edit
      ? { fan: { hash: hash(edit), wedge: wedge!, nodes: gunzipSync(edit).readInt32LE(20) } }
      : {}),
    goal: goal.toArray(),
    tip,
    errors,
    travel: Math.max(...motion.travel),
    bulk,
    sweep: summary,
    sample,
    ...(rounded
      ? {
          refinement: {
            cutoffs,
            risk,
            high,
            planHash: hash(Buffer.from(JSON.stringify(plan))),
            bends: plan.bends.length,
            insets: plan.inset.length,
          },
        }
      : {}),
  }
  console.log(
    JSON.stringify({
      ...row,
      refinement: row.refinement ? { ...row.refinement, high: undefined } : undefined,
    }),
  )
  return row
}
const rows = beak ? [await inspect(17)] : await Promise.all([inspect(9), inspect(17)])
if (flags.includes('--record'))
  writeFileSync(file, JSON.stringify(rows, null, rounded ? undefined : 2) + '\n')
else if (!flags.includes('--candidate')) {
  function compare(a: unknown, b: unknown) {
    if (typeof a === 'number' && typeof b === 'number' && !Number.isInteger(a))
      assert(Math.abs(a - b) < 1e-8)
    else if (a && b && typeof a === 'object' && typeof b === 'object') {
      assert.deepEqual(Object.keys(a), Object.keys(b))
      for (const key of Object.keys(a)) compare(Reflect.get(a, key), Reflect.get(b, key))
    } else assert.equal(a, b)
  }
  compare(JSON.parse(readFileSync(file, 'utf8')), rows)
}
if (flags.includes('--accept')) {
  for (const { step, bulk, sweep: r, sample } of rows) {
    if (
      r.gauge[1] > 0.071 * 1.02 ||
      r.skin[1] > 1.02 ||
      r.skin[0] < 0.98 ||
      bulk.min < 0.98 ||
      bulk.max > 1.02
    )
      console.error('第 ' + step + ' 步厚度或主变形超出 2% 筛查线。')
    if (sample.wrong) console.error('第 ' + step + ' 步的测区层序需要复核。')
  }
  console.error('未放行。缺少标定的纸张参数、全程连续实体轨迹与实物对照。')
  process.exitCode = 1
}
