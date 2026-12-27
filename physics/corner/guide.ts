import { simulate } from '../../src/models/crane/fold.ts'
import { mm, triangles, material } from '../../src/models/crane/pattern.ts'
import fs from 'node:fs'
const root = '.work/corner/'
fs.mkdirSync(root, { recursive: true })
const write = (name: string, array: number[]) =>
  fs.writeFileSync(root + name + '.dat', Buffer.from(new Float64Array(array).buffer))
write(
  'tri',
  triangles.flatMap((t) => t.ids),
)
write(
  'uv',
  material.flatMap((v) => [v.x * mm, v.y * mm]),
)
const times = Array.from({ length: 13 * 180 + 1 }, (_, i) => 5 + i / 180)
write(
  'xyz',
  times.flatMap((t) => simulate(t, true).flatMap((v) => v.toArray())),
)
