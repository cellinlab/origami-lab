import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { driveData } from '../src/line/preformMap.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
const s = lineSheet(),
  entry = s.poles(0)
const delta = new Int32Array((88 * 3 * 115 * 116) / 2)
let m = 0
for (let k = 1; k <= 162; k++) {
  if (k >= 75 && k <= 148) continue
  const prev = s.poles(k - 1),
    next = s.poles(k)
  for (let i = 0; i < 115; i++)
    for (let j = i; j < 115; j++)
      for (let d = 0; d < 3; d++) {
        const t = (i * 115 + j) * 3 + d
        delta[m++] = next[t] * 2 ** 23 - Math.round(prev[t] * 2 ** 23)
      }
}
const bytes = Buffer.concat([Buffer.from(entry.buffer), Buffer.from(delta.buffer)])
const packed = unpackForm(Uint8Array.from(bytes).buffer)
for (let k = 0; k <= 162; k++) {
  const v = s.poles(k)
  if (packed.poles(k).some((x, i) => x !== v[i])) throw Error('preform roundtrip ' + k)
}
const data = gzipSync(bytes, { level: 9 }),
  hash = createHash('sha256').update(data).digest('hex')
writeFileSync('public/physics/preform.bin', data)
writeFileSync(
  'src/line/preform.json',
  [
    '{',
    '  "hash": "' + hash + '",',
    '  "drive": [',
    driveData(s)
      .map((row) => '    ' + JSON.stringify(row))
      .join(',\n'),
    '  ]',
    '}',
  ].join('\n') + '\n',
)
console.log(data.length, hash)
