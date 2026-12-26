import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'
import { magic, start, header, correct } from '../../src/physics/beak.ts'
import { units } from '../../src/physics/path.ts'
import { load } from '../round/files.ts'
const source = load(17)
const { count, series } = source
const n = source.frame(0).count,
  stride = n * 6
const buf = Buffer.alloc(header + 4 * stride * (count - start))
;[magic, 17, n, count, start].forEach((v, i) => buf.writeUInt32LE(v, 4 * i))
const ref = readFileSync('public/physics/body-17-b.bin')
const rows = []
for (let k = start; k < count; k++) {
  const row = readFileSync((process.argv[2] ?? '.work/beak/solution') + '/' + k + '.bin')
  const offset = ref.length - 8 * stride
  assert.equal(row.length, ref.length)
  assert(ref.subarray(0, offset).equals(row.subarray(0, offset)))
  rows.push(row.subarray(offset))
  for (let i = 0; i < stride; i++) {
    const z = Math.round((row.readDoubleLE(offset + i * 8) - series[k][i]) * units)
    assert(Number.isSafeInteger(z) && z >= -(2 ** 31) && z < 2 ** 31)
    const code = (z << 1) ^ (z >> 31)
    for (let t = 0; t < 4; t++)
      buf[header + 4 * stride * (k - start) + t * stride + i] = (code >>> (t * 8)) & 255
  }
}
const result = correct(source, Uint8Array.from(buf).buffer)
for (const [k, row] of rows.entries())
  assert(Buffer.from(result.series[k + start].buffer).equals(row))
const packed = gzipSync(buf, { level: 9 })
writeFileSync('.work/beak/packed.bin', packed)
console.log(packed.length, 'bytes')
