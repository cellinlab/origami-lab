import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodePetal, retained } from '../../src/physics/petal.ts'

const read = (name: string) =>
  Uint8Array.from(gunzipSync(readFileSync('public/physics/' + name + '.bin'))).buffer
const path = decodePetal(retained(read('petal'), read('retained')))
mkdirSync('.work/petal', { recursive: true })
for (const k of [0, path.count])
  writeFileSync('.work/petal/seed-' + k + '.dat', Buffer.from(path.poles(k).buffer))
