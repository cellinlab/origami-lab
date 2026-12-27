import { createHash } from 'node:crypto'
import { writeFileSync, appendFileSync } from 'node:fs'
import { bodyMotion } from '../../src/physics/body.ts'
import { resolution, type Petal } from '../../src/physics/petal.ts'

export function dump(path: Pick<Petal, 'at' | 'count'>, file: string, samples = resolution) {
  const grid = (i: number) => path.at(i / path.count).grid(samples)
  const first = grid(0)
  const { n, skin } = bodyMotion(first, first)
  const digest = createHash('sha256')
  writeFileSync(file, Buffer.alloc(0))
  function add(b: ArrayBufferLike) {
    const bytes = Buffer.from(b)
    digest.update(bytes)
    appendFileSync(file, bytes)
  }
  add(new Uint32Array([n * 2, skin.length, path.count]).buffer)
  add(Uint32Array.from(skin.flat()).buffer)
  for (let i = 0; i <= path.count; i++) {
    const { x, d } = i ? grid(i) : first
    const v = new Float64Array(n * 6)
    for (let j = 0; j < n; j++) {
      x[j]
        .clone()
        .add(d[j])
        .toArray(v, j * 3)
      x[j].sub(d[j]).toArray(v, (j + n) * 3)
    }
    add(v.buffer)
  }
  return digest.digest('hex')
}
