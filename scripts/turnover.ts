import { spawnSync, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { Vector3 as V } from 'three'
import { turnaround, turnParts, world, rotating, marks, rig } from '../src/line/turnover.ts'
import { d } from '../src/line/cycle.ts'
import { crossing } from '../src/line/check.ts'
import type { Part } from '../src/line/machine.ts'
import kami from '../src/physics/kami.json' with { type: 'json' }
import { lineSheet } from './lineSheet.ts'
import { dump } from '../physics/petal/grid.ts'
const dir = '.work/turn'
mkdirSync(dir, { recursive: true })
const sheet = lineSheet()
const mesh = existsSync('.work/petal/kami.grid')
  ? '.work/petal/kami.grid'
  : '.work/handoff/kami.grid'
if (!existsSync(mesh)) {
  mkdirSync('.work/handoff', { recursive: true })
  dump(sheet, mesh, 224)
}
const hash = createHash('sha256')
for await (const chunk of createReadStream(mesh)) hash.update(chunk)
if (hash.digest('hex') !== kami.gridHash) throw Error('old 72um grid')
const plan = turnaround(sheet),
  moving = plan.all.map(turnParts)
let checked = 0,
  radius = 0
const parts = moving.map((row, i) =>
  row.map((p) =>
    rotating(p) ? { ...p, center: world(plan.all[i], new V(...p.center)).toArray() } : p,
  ),
)
function turnBox(p: Part) {
  const r = Math.hypot(Math.abs(p.center[0]) + p.size[0] / 2, Math.abs(p.center[2]) + p.size[2] / 2)
  radius = Math.max(r, radius)
  return {
    ...p,
    center: [0, p.center[1], d.deck + rig.turnZ],
    size: [2 * r, p.size[1], 2 * r],
  } as Part
}
for (let i = 1; i < moving.length; i++) {
  const spin = plan.all[i - 1].angle !== plan.all[i].angle
  const a = parts[i - 1],
    b = parts[i]
  for (let j = 0; j < a.length; j++)
    for (let l = 0; l < j; l++) {
      const p = a[j],
        q = a[l],
        pair = p.id + ' ' + q.id
      if (pair === 'handoff-tip tool1-cup') continue // checked against the actual lip in scripts/handoff.ts
      if (p.group === q.group && /^turn-\d$/.test(p.group)) {
        if (/rod(\d).*bearing\1|stem(\d).*rod\2|pad(\d).*stem\3/.test(pair)) continue
        if (/pad1.*pad0/.test(pair)) {
          const e = (row: Part[]) => new V(...row[j].center).sub(new V(...row[l].center))
          const x = e(moving[i - 1]),
            y = e(moving[i]),
            n = x.clone().add(y).normalize()
          if (Math.min(n.dot(x), n.dot(y)) <= rig.ball * 2) throw Error('finger contact')
          continue
        }
      }
      if (spin) {
        if (rotating(p) === rotating(q)) continue
        const r = rotating(p) ? turnBox(moving[i][j]) : p,
          s = rotating(q) ? turnBox(moving[i][l]) : q
        if (crossing(r, s, r, s)) throw Error('rotor clearance ' + pair)
      } else if (crossing(p, q, b[j], b[l])) throw Error(i + ' ' + pair)
      checked++
    }
}
console.log(
  'B09/B10',
  parts.length,
  'poses',
  parts[0].length,
  'parts',
  checked,
  'pairs, max radius',
  radius,
)
// Each projected triangle has equal area in the square reference
// sheet. Its three vertices therefore carry equal shares of its mass.
const centers = sheet.at(1).grid(224).x
const centroid = new V()
for (let j = 0; j < 224; j++)
  for (let i = 0; i < 224; i++) {
    const a = j * 225 + i
    for (const k of [
      a,
      a + 1,
      a + 225,
      a + 226,
      ...((i + j) % 2 ? [a + 1, a + 225] : [a, a + 226]),
    ])
      centroid.add(centers[k])
  }
centroid.divideScalar(6 * 224 ** 2)
console.log('centroid', centroid.toArray())
const text = [
  plan.all.length + ' ' + parts[0].length + ' ' + plan.start,
  ...plan.all.map((q, i) => {
    const angle = q.angle ? 1 : 0
    return [
      [q.drive.k, d.deck + q.height, angle].join(' '),
      ...moving[i].map((p) => [p.id, Number(rotating(p)), ...p.center, ...p.size].join(' ')),
    ].join('\n')
  }),
].join('\n')
const exe = dir + '/check'
execFileSync('c++', [
  '-std=c++20',
  '-O3',
  '-ffp-contract=off',
  'physics/line/turnover.cpp',
  '-o',
  exe,
])
const run = spawnSync(exe, [mesh], { input: text, encoding: 'utf8' })
console.log(run.stdout)
if (run.status !== 0) throw Error(run.stderr)
writeFileSync(
  dir + '/motion.json',
  JSON.stringify({
    start: plan.start,
    rig,
    marks,
    nodes: plan.all,
    checked,
    radius,
    grid: kami.gridHash,
    centroid: centroid.toArray(),
  }),
)
writeFileSync(
  dir + '/layout.json',
  JSON.stringify([2, 134, 137].map((i) => moving[plan.start + i])),
)
