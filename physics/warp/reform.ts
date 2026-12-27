import { createHash } from 'node:crypto'
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs'
import { loadCarrier, loadFlow } from './readReform.ts'
import { warpMesh } from '../../src/physics/warpMesh.ts'
mkdirSync('.work/sequence', { recursive: true })
const adjust = process.argv.includes('--carrier')
const w = warpMesh(adjust ? loadCarrier() : loadFlow()).refined()
const file = openSync(
  adjust ? '.work/sequence/carrier72.grid' : '.work/sequence/reform72.grid',
  'w',
)
const hash = createHash('sha256')
function put(a: Uint32Array | Float32Array) {
  hash.update(a)
  if (writeSync(file, a) !== a.byteLength) throw Error('short write')
}
put(new Uint32Array([w.count, w.faces.length / 3, w.steps]))
put(new Uint32Array(w.faces))
for (let k = 0; k <= w.steps; k++) put(w.frame(k))
closeSync(file)
console.log(w.count, w.faces.length / 3, w.steps, hash.digest('hex'))
