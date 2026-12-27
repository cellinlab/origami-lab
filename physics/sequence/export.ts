import { createHash } from 'node:crypto'
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs'
import { sequenceMesh } from '../../src/physics/sequenceMesh.ts'
mkdirSync('.work/sequence', { recursive: true })
const { first, second } = sequenceMesh()
for (const [name, m] of [
  ['assemble', first],
  ['squeeze', second],
] as const) {
  const file = openSync('.work/sequence/' + name + '.grid', 'w')
  const h = createHash('sha256')
  function emit(v: Uint32Array | Float32Array) {
    h.update(v)
    if (writeSync(file, v) !== v.byteLength) throw Error('short write')
  }
  emit(new Uint32Array([m.count, m.faces.length / 3, m.steps]))
  emit(new Uint32Array(m.faces))
  for (let i = 0; i <= m.steps; i++) emit(m.frame(i))
  closeSync(file)
  console.log(name, m.count, m.faces.length / 3, m.steps, h.digest('hex'))
}
