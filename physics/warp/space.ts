import { openSync, writeSync, closeSync, mkdirSync } from 'node:fs'
import { loadSpace } from './readReform.ts'
import { spaceMesh } from '../../src/physics/space.ts'
const { start, initial, turn } = spaceMesh(loadSpace())
function emit(name: string, k: number, at: (i: number) => Float32Array) {
  const path = '.work/sequence/' + name + '.grid'
  const file = openSync(path, 'w')
  writeSync(file, new Uint32Array([start.count, start.faces.length / 3, k]))
  writeSync(file, new Uint32Array(start.faces))
  for (let i = 0; i <= k; i++) writeSync(file, at(i))
  closeSync(file)
  console.log(path, start.count, start.faces.length / 3, k)
}
mkdirSync('.work/sequence', { recursive: true })
emit('spaceBad', 1, (i) => initial(167 + i, true))
emit('spaceStart', 228, initial)
emit('spaceEnd', 60, turn)
