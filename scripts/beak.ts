// Generate every C17 node directly from the same 72 µm shell used by the viewer.
import { mkdirSync, openSync, closeSync, writeSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { Vector3 as V } from 'three'
import { loadSpace } from '../physics/warp/readReform.ts'
import { spaceMesh } from '../src/physics/space.ts'
import { headroom } from '../src/line/cycle.ts'
import { marks, tools, pieces, type Part } from '../src/line/beak.ts'
import { crossing } from '../src/line/check.ts'
const dir = '.work/beak'
mkdirSync(dir, { recursive: true })
const lab = spaceMesh(loadSpace(true)),
  plan = tools(lab)
const nodes = [],
  file = openSync(dir + '/neck.grid', 'w')
writeSync(file, new Uint32Array([lab.start.count, lab.start.faces.length / 3, marks.at(-1)!]))
writeSync(file, new Uint32Array(lab.start.faces))
let projection = 1
for (let i = 0; i <= marks.at(-1)!; i++) {
  const q = plan.node(i)
  if (i > marks[6] && i <= marks[7]) {
    const a = nodes[i - 1],
      d = a.point.clone().sub(q.point).normalize()
    projection = Math.min(projection, d.dot(a.normal), d.dot(q.normal))
  }
  nodes.push(q)
  writeSync(file, plan.mesh(q.k))
}
closeSync(file)
if (projection < 0.85) throw Error('push direction')
console.log('worst push projection', projection)
const parts = nodes.map(pieces)
function box(p: Part) {
  const delta = p.a.clone().sub(p.b)
  const size =
    p.size ?? new V(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z)).addScalar(2 * p.r)
  // Flat ends of rods parallel to X. No extension along their axis.
  if (/^(pin-|collar-|fork$|spindle$)/.test(p.id)) {
    if (delta.y || delta.z) throw Error('axial alignment')
    size.x = Math.abs(delta.x)
  }
  return {
    id: p.id,
    group: p.group,
    size: size.toArray(),
    center: p.a.clone().lerp(p.b, 0.5).toArray(),
    shape: 'box' as const,
    paint: 'steel' as const,
  }
}
// A fixed separating axis through the whole interval. Pad normals
// stay in the cone spanned by the endpoint normals.
function spaced(a: Part, b: Part, c: Part, d: Part) {
  const axis = a.a.clone().sub(b.a).add(c.a).sub(d.a).normalize()
  function reach(p: Part, q: Part) {
    if (!p.id.startsWith('pad-')) return p.r
    const x = [p, q].map((o) => axis.dot(o.b.clone().sub(o.a).normalize()))
    const m = x[0] * x[1] > 0 ? Math.min(...x.map(Math.abs)) : 0
    return p.r * Math.sqrt(Math.max(0, 1 - m * m))
  }
  const ends = (v: Part) => [v.a.dot(axis), v.b.dot(axis)]
  return (
    Math.min(...ends(a), ...ends(c)) - Math.max(...ends(b), ...ends(d)) >
    reach(a, c) + reach(b, d) + 1e-6
  )
}
const groups = parts.map((row) => row.map(box))
let checks = 0
for (let i = 1; i < parts.length; i++) {
  const a = groups[i - 1],
    b = groups[i]
  for (let j = 0; j < a.length; j++)
    for (let l = 0; l < j; l++) {
      const p = b[j],
        q = b[l]
      if (p.group === q.group) continue
      const pair = [p.id, q.id].join(' ')
      // The two pin collars sit flush on the fork. Linear bearings
      // and chuck have explicit bores in CAD, checked there at both extremes.
      if (pair === 'jaw-Z spindle' || /^sled track-/.test(pair) || /^chuck cross-/.test(pair))
        continue
      if (crossing(a[j], a[l], p, q)) {
        const A = parts[i - 1],
          B = parts[i]
        if (B[j].size || B[l].size || !spaced(A[j], A[l], B[j], B[l])) throw Error(i + ' ' + pair)
      }
      checks++
    }
}
console.log(parts[0].length, 'pieces,', checks, 'external box pairs')
const input = [
  headroom + ' ' + parts[0].length,
  ...parts.flatMap((row) =>
    row.map((p) =>
      [p.id, ...p.a.toArray(), ...p.b.toArray(), p.r, ...(p.size ?? new V()).toArray()].join(' '),
    ),
  ),
].join('\n')
const exe = dir + '/clear'
execFileSync('c++', ['-O3', '-std=c++20', 'physics/line/beak.cpp', '-o', exe])
const run = (offset = '0') =>
  spawnSync(exe, [dir + '/neck.grid', offset], { input, encoding: 'utf8' })
const result = run()
console.log(result.stdout)
if (result.status !== 0) throw Error(result.stderr)
const bad = run(String(headroom - 5))
if (bad.status !== 1 || !bad.stderr.includes('table'))
  throw Error('missed previous deck height: ' + bad.stderr)
console.log('negative control:', bad.stderr)
writeFileSync(dir + '/motion.json', JSON.stringify({ headroom, marks, nodes, projection }))
writeFileSync(dir + '/parts.json', JSON.stringify(parts))
