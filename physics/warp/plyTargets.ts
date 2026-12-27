import { loadSpace, loadCarrier, loadFlow } from './readReform.ts'
import { history, fieldAt, sourceAt, type Point } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { station, targets } from '../../src/physics/warpLayers.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { spaceMesh } from '../../src/physics/space.ts'
const relax = process.argv.includes('--relax')
const wide = relax || process.argv.includes('--space')
const adjust = process.argv.includes('--carrier')
const root = relax
  ? '.work/sequence/relax/'
  : wide
    ? '.work/sequence/space/'
    : adjust
      ? '.work/sequence/carrier/'
      : '.work/sequence/ply/'
mkdirSync(root, { recursive: true })
const f = wide ? loadSpace(relax) : adjust ? loadCarrier() : loadFlow(),
  s = history(trials[1], f)
type Vec = [number, number, number]
// Higher resolution at the reverse fold. The 1/n² factor preserves
// relative quadrature weights across the two grid spacings.
const ds = 0.2
const data = []
for (let i = 0; i * ds < 63; i++) {
  for (let j = 0; j <= i; j++) {
    // Sample the reverse fold, the long diagonal crease and both cut rims.
    const focus =
      (i * ds >= 10 && i * ds < 24 && j * ds < 10) ||
      Math.abs(ds * (j - 0.4142 * i) - 0.5) < 1.5 ||
      Math.hypot(i, j) * ds > 60 ||
      i * ds < 7
    const n = relax ? (focus ? 4 : 2) : i * ds >= 11 && i * ds < 24 ? 4 : 1
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const x = (i + (a + 0.5) / n) * ds
        const y = (j + (b + 0.25) / n) * ds
        if (x < y || Math.hypot(x, y) < 3.001 || Math.hypot(x, y) > 62.999) continue
        data.push([x, y, 1 / n ** 2, 0])
      }
  }
}
for (let k = relax ? 15 : 5; k <= 60; k += 5) {
  const at = fieldAt(s[408 + k]),
    eps = 1e-6
  function f(x: number, y: number) {
    return at({ x, y, z: 0 })
  }
  function diff(a: Point, b: Point): Vec {
    return [(a.x - b.x) / 2 / eps, (a.y - b.y) / 2 / eps, (a.z - b.z) / 2 / eps]
  }
  function dot(a: Vec, b: Vec) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  }
  const arr = new Float64Array(data.length * 7)
  for (const [i, d] of data.entries()) {
    const [x, y] = d
    const u = diff(f(x + eps, y), f(x - eps, y)),
      v = diff(f(x, y + eps), f(x, y - eps))
    arr.set([...d, dot(u, u), dot(u, v), dot(v, v)], 7 * i)
  }
  writeFileSync(root + 'adaptive' + ds + '_' + k + '.dat', arr)
  console.log(ds, k, data.length)
}

// Keep the material sector labels stable at the terminal section.
if (relax) process.exit(0)
const rays = station(wide ? spaceMesh(f) : warpMesh(f), true)
const near = []
for (const t of [null, ...trials]) {
  const stage = history(t ?? trials[0], f)[468]
  for (const { hits } of rays)
    for (const [i, { source }] of hits.entries()) {
      const p = sourceAt(stage, source, !!t)
      const angle = (Math.atan2(p.y, p.x) * 16) / Math.PI
      const margin = (Math.hypot(p.y, p.x) * Math.abs(angle - Math.round(angle)) * Math.PI) / 16
      if (wide) {
        if (margin < 0.65)
          near.push([p.x, Math.abs(p.y), Math.abs(Number(targets[1][i >> 1]) - 4.5) - 0.5])
      } else if (margin < 0.3) near.push([p.x, Math.abs(p.y), margin])
    }
}
console.log(near.length, Math.min(...near.map((v) => v[2])))
writeFileSync(root + 'near.json', JSON.stringify(near))
