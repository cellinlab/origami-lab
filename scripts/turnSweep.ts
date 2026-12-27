import { spawnSync, execFileSync } from 'node:child_process'
import { Vector3 as V } from 'three'
import { type Transfer, world, rotating, rig } from '../src/line/turnover.ts'
import { d } from '../src/line/cycle.ts'
import { crossing } from '../src/line/check.ts'
import type { Part } from '../src/line/machine.ts'
export function sweep(
  dir: string,
  mesh: string,
  plan: { start: number; all: Transfer[] },
  moving: Part[][],
  reverse = false,
) {
  let checked = 0,
    radius = 0
  const parts = moving.map((row, i) =>
    row.map((p) =>
      reverse && p.id === 'tool1-cup'
        ? { ...p, size: [8.4, 8.4, 8] as [number, number, number] }
        : rotating(p)
          ? { ...p, center: world(plan.all[i], new V(...p.center)).toArray() }
          : p,
    ),
  )
  function turnBox(p: Part) {
    const r = Math.hypot(
      Math.abs(p.center[0]) + p.size[0] / 2,
      Math.abs(p.center[2]) + p.size[2] / 2,
    )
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
        if (!reverse && pair === 'handoff-tip tool1-cup') continue // checked against the actual lip in scripts/handoff.ts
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
    reverse ? 'B10-reverse' : 'B09/B10',
    parts.length,
    'poses',
    parts[0].length,
    'parts',
    checked,
    'pairs, max radius',
    radius,
  )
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
  const run = spawnSync(exe, reverse ? [mesh, 'reverse'] : [mesh], {
    input: text,
    encoding: 'utf8',
  })
  console.log(run.stdout)
  if (run.status !== 0) throw Error(run.stderr)

  return { checked, radius }
}
