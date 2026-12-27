import { createHash } from 'node:crypto'
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { loadFlow } from './readReform.ts'
import assert from 'node:assert/strict'
mkdirSync('.work/sequence', { recursive: true })
const lab = warpMesh(loadFlow(), true)
const w = lab.start
const file = openSync('.work/sequence/bow.grid', 'w')
const hash = createHash('sha256')
function put(a: Uint32Array | Float32Array) {
  hash.update(a)
  if (writeSync(file, a) !== a.byteLength) throw Error('short write')
}
put(new Uint32Array([w.count, w.faces.length / 3, 84]))
put(new Uint32Array(w.faces))
for (let k = 0; k <= 84; k++) {
  const { positions, faces } = lab.frame(240 + k)
  assert.equal(faces, w.faces)
  const back = lab.frame(408 - k)
  assert.deepEqual(positions, back.positions.subarray(0, positions.length))
  if (k) assert.equal(back.faces, faces)
  put(positions)
}
closeSync(file)
console.log(w.count, w.faces.length / 3, 84, hash.digest('hex'))
