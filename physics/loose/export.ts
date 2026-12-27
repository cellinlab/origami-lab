import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { looseMesh } from '../../src/physics/looseMesh.ts'
const dir = '.work/sequence/'
mkdirSync(dir, { recursive: true })
const kami = process.argv.includes('--kami')
const name = kami ? 'loose72' : 'loose'
const m = looseMesh(undefined, true, kami ? 0.072 : undefined)
const file = dir + name + '.grid'
writeFileSync(dir + name + '-parents.dat', Buffer.from(Uint32Array.from(m.parents.flat()).buffer))
writeFileSync(file, Buffer.alloc(0))
const h = createHash('sha256')
function write(v: Uint32Array | Float32Array) {
  h.update(v)
  appendFileSync(file, Buffer.from(v.buffer))
}
write(new Uint32Array([m.count, m.faces.length / 3, m.steps]))
write(new Uint32Array(m.faces))
for (let k = 0; k <= m.steps; k++) write(m.frame(k))
console.log(file, m.count, m.faces.length / 3, m.steps, h.digest('hex'))
if (kami) process.exit(0)
// Endpoint control. This is a static pair of back-fold states, not a sweep.
const coarse = looseMesh(undefined, false)
writeFileSync(
  dir + 'loose-control.grid',
  Buffer.concat(
    [
      new Uint32Array([coarse.count, coarse.faces.length / 3, 1]),
      new Uint32Array(coarse.faces),
      coarse.frame(69),
      coarse.frame(72),
    ].map((a) => Buffer.from(a.buffer)),
  ),
)
