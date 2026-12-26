import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { units } from '../../src/physics/path.ts'
import { correct } from '../../src/physics/beak.ts'
import { adjust, tag } from '../../src/physics/fan.ts'
import { load, save } from '../round/files.ts'
import beak from '../../src/physics/beak.json' with { type: 'json' }
import { hash } from '../round/files.ts'
const joined = process.argv.includes('--join')
const dir = joined ? '.work/join' : '.work/fan'
const input = readFileSync('public/physics/beak.bin')
assert.equal(hash(input), beak[0].beak.hash)
for (const t of [9, 17] as const) {
  const old = load(t)
  const track = t === 9 ? old : correct(old, Uint8Array.from(gunzipSync(input)).buffer)
  if (process.argv.includes('--input')) {
    save(track, t, dir + '/input')
    continue
  }
  const { pivot, count, series } = track
  const n = track.frame(pivot).count
  const ref = readFileSync('public/physics/body-' + t + '-b.bin')
  const mask = readFileSync(dir + '/' + t + '.ids', 'utf8')
    .trim()
    .split(/\s+/)
    .map(Number)
  const data = Buffer.alloc(4 * (6 + mask.length * (1 + count * 6)))
  let q = 0
  const write = (i: number) => {
    data.writeInt32LE(i, q)
    q += 4
  }
  ;[tag, t, n, count, pivot, mask.length, ...mask].forEach(write)
  const target: Float64Array[] = []
  for (let k = 0; k < count; k++) {
    const file = readFileSync(dir + '/fitted/' + t + '/' + k + '.bin')
    const offset = file.length - 48 * n
    assert.equal(file.length, ref.length)
    assert(file.subarray(0, offset).equals(ref.subarray(0, offset)))
    const y = new Float64Array(Uint8Array.from(file.subarray(offset)).buffer)
    target.push(y)
    for (const i of mask)
      for (const off of [0, n])
        for (let j = 0; j < 3; j++) {
          const v = 3 * (off + i) + j
          write(Math.round((y[v] - series[k][v]) * units))
        }
  }
  const result = adjust(track, t, Uint8Array.from(data).buffer)
  for (const [k, row] of result.series.entries())
    assert(row.every((z, j) => Math.abs(z - target[k][j]) <= 0.500001 / units))
  const out = dir + '/candidate'
  mkdirSync(out, { recursive: true })
  writeFileSync(out + (joined ? '/join-' : '/fan-') + t + '.bin', gzipSync(data, { level: 9 }))
}
