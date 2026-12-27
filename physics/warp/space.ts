import { openSync, writeSync, closeSync, mkdirSync, renameSync } from 'node:fs'
import { loadSpace } from './readReform.ts'
import { spaceMesh } from '../../src/physics/space.ts'
const balance = process.argv.includes('--balance')
const { start, initial, turn } = spaceMesh(loadSpace(balance))
function emit(name: string, k: number, at: (i: number) => Float32Array) {
  const path = '.work/sequence/' + name + '.grid'
  // A running sweep must never observe a truncated mesh during re-export.
  const temporary = path + '.' + process.pid + '.tmp'
  const file = openSync(temporary, 'w')
  writeSync(file, new Uint32Array([start.count, start.faces.length / 3, k]))
  writeSync(file, new Uint32Array(start.faces))
  for (let i = 0; i <= k; i++) writeSync(file, at(i))
  closeSync(file)
  renameSync(temporary, path)
  console.log(path, start.count, start.faces.length / 3, k)
}
mkdirSync('.work/sequence', { recursive: true })
emit('spaceBad', 1, (i) => initial(167 + i, true))
emit('spaceStart', 228, initial)
emit(balance ? 'balanceEnd' : 'spaceEnd', 60, turn)
