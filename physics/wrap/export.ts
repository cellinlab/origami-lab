import { createHash } from 'node:crypto'
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs'
import { cases, display, ticks } from '../../src/physics/wrapMesh.ts'
mkdirSync('.work/wrap', { recursive: true })
for (const i of cases.keys()) {
  const { faces, points, frame } = display(i)
  const file = openSync('.work/wrap/' + i + '.grid', 'w')
  const hash = createHash('sha256')
  function emit(x: Uint32Array | Float32Array) {
    const buf = Buffer.from(x.buffer, x.byteOffset, x.byteLength)
    hash.update(buf)
    if (writeSync(file, buf) !== buf.byteLength) throw Error('incomplete mesh')
  }
  emit(new Uint32Array([points.length, faces.length / 3, ticks]))
  emit(new Uint32Array(faces))
  for (let k = 0; k <= ticks; k++) emit(frame(k))
  closeSync(file)
  console.log(i, points.length, faces.length / 3, hash.digest('hex'))
}
