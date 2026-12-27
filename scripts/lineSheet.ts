import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodePetal, retained } from '../src/physics/petal.ts'
import { decodeKami } from '../src/physics/kami.ts'
import kami from '../src/physics/kami.json' with { type: 'json' }
import src from '../src/physics/relieve.json' with { type: 'json' }
function load(n: string, hash: string) {
  const data = readFileSync('public/physics/' + n + '.bin')
  if (createHash('sha256').update(data).digest('hex') !== hash) throw Error('stale input')
  return Uint8Array.from(gunzipSync(data)).buffer
}
export function lineSheet() {
  return decodeKami(
    decodePetal(
      retained(load('petal', src.hash), load('retained', src.tail)),
      load('gather', src.gather),
      load('relieve', src.relief),
    ),
    load('kami', kami.hash),
  )
}
