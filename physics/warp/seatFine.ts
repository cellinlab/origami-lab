// Refine the reverse arc in the original paper chart, then bend every
// new vertex independently. This is a second collision test, not an
// interpolation of the coarse frame after folding.
import { mkdirSync, closeSync, openSync, writeSync } from 'node:fs'
import { warpMesh } from '../../src/physics/warpMesh.ts'
import { bow, width } from '../../src/physics/seat.ts'
import { subdivide } from '../../src/physics/subdivide.ts'
const mesh = warpMesh(undefined, true)
const { rows, faces: coarse } = mesh.start
const raw = rows.slice()
const { faces } = subdivide(coarse, raw.length, (i, j) => {
  const p = raw[i],
    q = raw[j]
  if (
    Math.max(Math.abs(p.y), Math.abs(q.y)) > width + 1e-9 ||
    Math.abs(p.y - q.y) <= width / 64 + 1e-9
  )
    return false
  raw.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 })
  return true
})
console.log(raw.length, faces.length / 3)
mkdirSync('.work/sequence', { recursive: true })
const fd = openSync('.work/sequence/bowFine.grid', 'w')
function put(buf: Float32Array | Uint32Array) {
  if (writeSync(fd, buf) !== buf.byteLength) throw Error('short write')
}
put(new Uint32Array([raw.length, faces.length / 3, 84]))
put(new Uint32Array(faces))
let worst = 0
for (let i = 0; i <= 84; i++) {
  const frame = new Float32Array(raw.length * 3),
    op = bow(i)
  for (const [j, p] of raw.entries()) {
    const q = op.at(p)
    frame[3 * j] = q.x
    frame[3 * j + 1] = q.y
    frame[3 * j + 2] = q.z
  }
  const original = mesh.frame(240 + i).positions
  for (let j = 0; j < original.length; j++)
    worst = Math.max(worst, Math.abs(original[j] - frame[j]))
  put(frame)
}
closeSync(fd)
console.log('original vertices', worst)
if (worst !== 0) throw Error('changed source')
