import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'
import { decode } from '../../src/physics/body.ts'
import { header, units, version } from '../../src/physics/path.ts'

// Never overwrite a web asset with an unchecked solution.
const [stepArg, beforeArg, afterArg = '0'] = process.argv.slice(2)
const step = Number(stepArg),
  before = Number(beforeArg),
  after = Number(afterArg)
assert((step === 9 || step === 17) && [before, after].every((v) => Number.isInteger(v) && v >= 0))
const count = before + after + 1
assert(count >= 2 && count <= 1024)
const dir = '.work/path/' + step
const root = readFileSync('public/physics/body-' + step + '-b.bin')
const base = decode(Uint8Array.from(root).buffer)
const n = base.count,
  stride = 6 * n
const data = Buffer.alloc(header + (count - 1) * stride * 4)
;[version, step, n, count, before].forEach((v, k) => data.writeUInt32LE(v, 4 * k))
let offset = header
for (const [label, total] of [
  ['back', before],
  ['forward', after],
] as const) {
  const prev = new Float64Array(stride)
  for (let k = 0; k < total; k++) {
    const row = readFileSync(dir + '/' + label + '/' + k + '.bin')
    // The UV array, triangle winding and node identities must stay fixed.
    assert(
      row.length === root.length &&
        row.subarray(0, root.length - 72 * n).equals(root.subarray(0, root.length - 72 * n)),
    )
    for (let i = 0; i < stride; i++) {
      const j = root.length - 8 * (stride - i)
      const z = Math.round((row.readDoubleLE(j) - root.readDoubleLE(j)) * units)
      const delta = z - prev[i]
      assert(Number.isSafeInteger(z) && delta >= -(2 ** 31) && delta < 2 ** 31)
      const code = (delta << 1) ^ (delta >> 31)
      for (let t = 0; t < 4; t++) data[offset + i + t * stride] = (code >>> (8 * t)) & 255
      prev[i] = z
    }
    offset += stride * 4
  }
}
mkdirSync(dir, { recursive: true })
const packed = gzipSync(data, { level: 6 })
writeFileSync(dir + '/packed.bin', packed)
console.log(step, before, after, packed.length)
