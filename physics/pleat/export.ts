import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { guideMesh } from '../../src/physics/pleatMesh.ts'
const mesh = guideMesh()
mkdirSync('.work/sequence', { recursive: true })
const file = '.work/sequence/pleat.grid'
const h = createHash('sha256')
writeFileSync(file, '')
function put(a: Uint32Array | Float32Array) {
  const b = Buffer.from(a.buffer)
  appendFileSync(file, b)
  h.update(b)
}
put(new Uint32Array([mesh.count, mesh.faces.length / 3, mesh.steps]))
put(new Uint32Array(mesh.faces))
for (let i = 0; i <= mesh.steps; i++) put(mesh.frame(i))
const hash = h.digest('hex')
console.log(mesh.count, mesh.faces.length / 3, hash)
assert.equal(hash, '41cdd55775eb85ff9c49d68760a64100b2bd93b68230cf4a44d4b93479b4bb1e')
const labels = Buffer.from(new Float64Array(mesh.rows.flatMap(({ x, y, z }) => [x, y, z])).buffer)
writeFileSync('.work/sequence/pleat.material', labels)
console.log(createHash('sha256').update(labels).digest('hex'))
