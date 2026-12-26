import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { endianness } from 'node:os'
import { gunzipSync } from 'node:zlib'
import { decode, type Step } from '../../src/physics/body.ts'
import { unpack, type Track } from '../../src/physics/path.ts'
import bodies from '../../src/physics/body.json' with { type: 'json' }
import paths from '../../src/physics/paths.json' with { type: 'json' }

export const root = '.work/round'
export const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
export function load(step: Step) {
  assert.equal(endianness(), 'LE')
  const ref = readFileSync('public/physics/body-' + step + '-b.bin')
  const bytes = readFileSync('public/physics/path-' + step + '.bin')
  assert.equal(hash(ref), bodies.find((p) => p.step === step)!.hash[1])
  assert.equal(hash(bytes), paths.find((p) => p.step === step)!.hash)
  return unpack(
    Uint8Array.from(gunzipSync(bytes)).buffer,
    decode(Uint8Array.from(ref).buffer),
    step,
  )
}
export function save(track: Track, step: number, output = root) {
  const folder = output + '/' + step + '/decoded'
  mkdirSync(folder, { recursive: true })
  const { count: n, faces, u, seed } = track.frame(track.pivot)
  const prefix = Buffer.concat([
    Buffer.from(new Uint32Array([n, faces.length, ...faces.flat()]).buffer),
    Buffer.from(new Float64Array([...u, ...seed].flatMap((v) => v.toArray())).buffer),
  ])
  return track.series.map((row, k) => {
    const file = folder + '/' + k + '.bin'
    const data = Buffer.concat([prefix, Buffer.from(row.buffer, row.byteOffset, row.byteLength)])
    writeFileSync(file, data)
    return file
  })
}
