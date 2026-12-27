import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { reverseMesh } from '../../src/physics/tuckMesh.ts'
const root = '.work/sequence/'
mkdirSync(root, { recursive: true })
for (const fine of [true, false]) {
  const file = root + (fine ? 'tuck' : 'unrefined') + '.grid'
  const mesh = reverseMesh(undefined, fine)
  if (fine)
    writeFileSync(root + 'parents.dat', Buffer.from(Uint32Array.from(mesh.parents.flat()).buffer))
  const count = fine ? mesh.steps : 1
  const hash = createHash('sha256')
  writeFileSync(file, Buffer.alloc(0))
  function emit(array: Float32Array | Uint32Array) {
    const v = Buffer.from(array.buffer)
    hash.update(v)
    appendFileSync(file, v)
  }
  emit(new Uint32Array([mesh.count, mesh.faces.length / 3, count]))
  emit(new Uint32Array(mesh.faces))
  for (let i = 0; i <= count; i++) emit(mesh.frame(fine ? i : i * mesh.steps))
  console.log(file, mesh.count, mesh.faces.length / 3, hash.digest('hex'))
}
