import { createHash } from 'node:crypto'
import { mkdirSync, openSync, writeFileSync, writeSync, closeSync } from 'node:fs'
import { base, chart, cols, curvature, feedMesh, knots } from '../../src/physics/feed.ts'
mkdirSync('.work/feed', { recursive: true })
const { faces, points, frame } = feedMesh()
const file = openSync('.work/feed/sleeve.grid', 'w')
const hash = createHash('sha256')
function emit(x: Uint32Array | Float32Array) {
  const buf = Buffer.from(x.buffer, x.byteOffset, x.byteLength)
  hash.update(buf)
  if (writeSync(file, buf) !== buf.byteLength) throw Error('incomplete mesh')
}
emit(new Uint32Array([points.length, faces.length / 3, knots]))
emit(new Uint32Array(faces))
for (let k = 0; k <= knots; k++) emit(frame(k))
closeSync(file)
console.log(points.length, faces.length / 3, hash.digest('hex'))

// Pair the renderer's material coordinates with an independent implementation
// of the metric. Include the cylindrical parts between adjacent generators.
function crosscheck() {
  const q = chart()
  const centers = []
  for (let a = 0; a < q.length - cols; a++) {
    if (a % cols === cols - 1) continue
    const b = a + cols
    for (const i of [a, b + 1])
      centers.push({ x: (q[b].x + q[a + 1].x + q[i].x) / 3, y: (q[b].y + q[a + 1].y + q[i].y) / 3 })
  }
  const all = q.concat(centers)
  const values = all.flatMap(({ x, y }, i) => {
    const { b, z } = base({ x, y })
    const h = 1e-6
    const dx = i < q.length ? 0 : (base({ x: x + h, y }).b - base({ x: x - h, y }).b) / (2 * h)
    const dy = i < q.length ? 0 : (base({ x, y: y + h }).b - base({ x, y: y - h }).b) / (2 * h)
    return [x, y, b, z, curvature(b), dx, dy]
  })
  writeFileSync('.work/feed/chart.bin', new Float64Array(values))
}
crosscheck()
