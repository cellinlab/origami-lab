// Negative control. Carry the original feed tessellation into the same 24
// tightening steps, without aligning the triangles to the oblique fold.
import { feedMesh, knots } from '../../src/physics/feed.ts'
import { pressing, pressSteps } from '../../src/physics/sequence.ts'
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs'
const { faces, points } = feedMesh()
mkdirSync('.work/sequence', { recursive: true })
const file = openSync('.work/sequence/coarse.grid', 'w')
writeSync(file, new Uint32Array([points.length, faces.length / 3, pressSteps]))
writeSync(file, new Uint32Array(faces))
for (let i = 0; i <= pressSteps; i++) {
  const { map } = pressing(knots + i)
  const v = new Float32Array(3 * points.length)
  points.forEach((pt, j) => {
    const { x, y, z } = map(pt)
    v[3 * j] = x
    v[3 * j + 1] = y
    v[3 * j + 2] = z
  })
  writeSync(file, v)
}
closeSync(file)
