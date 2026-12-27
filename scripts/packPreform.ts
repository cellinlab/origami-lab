import { gzipSync, gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { driveData } from './formDrive.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { fixture } from '../src/line/handoff.ts'

const s = lineSheet(),
  entry = s.poles(0)
const prefix = s.tick(33)
if (prefix !== 34 || s.open !== fixture.first) throw Error('baseline timeline')
const proposal = () => {
  if (!process.argv.includes('--proposal')) {
    const locked = unpackForm(
      Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
    )
    return { turn: locked.turn, peak: locked.peak, fold: locked.poles }
  }
  const bytes = Uint8Array.from(readFileSync('.work/line/B07-proposal.bin')).buffer
  const [l, r] = new Uint32Array(bytes, 0, 2)
  if (bytes.byteLength !== 8 + (l + r) * entry.byteLength) throw Error('preform proposal length')
  return {
    turn: prefix + l,
    peak: prefix + l + r,
    fold: (k: number) =>
      new Float64Array(bytes, 8 + (k - prefix - 1) * entry.byteLength, entry.length),
  }
}
const { turn, peak, fold } = proposal()
const lifts = fixture.liftEnd - fixture.first
const dataFile = 'public/physics/preform.bin'
const delta = new Int32Array(((peak + lifts) * 3 * 115 * 116) / 2)
const net = (k: number) =>
  k <= prefix ? s.poles(k) : k <= peak ? fold(k) : s.poles(fixture.first + k - peak)
let m = 0
for (let k = 1; k <= peak + lifts; k++) {
  const prev = k === peak + 1 ? entry : net(k - 1),
    next = net(k)
  for (let i = 0; i < 115; i++)
    for (let j = i; j < 115; j++)
      for (let d = 0; d < 3; d++) {
        const idx = (i * 115 + j) * 3 + d
        delta[m++] = next[idx] * 2 ** 23 - Math.round(prev[idx] * 2 ** 23)
      }
}
const bytes = Buffer.concat([
  Buffer.from(new Uint32Array([0x32463742, turn, peak, lifts]).buffer),
  Buffer.from(entry.buffer),
  Buffer.from(delta.buffer),
])
const packed = unpackForm(Uint8Array.from(bytes).buffer)
for (let k = 0; k <= peak + lifts; k++) {
  const v = net(k)
  if (packed.poles(k <= peak ? k : k + peak).some((x, i) => x !== v[i]))
    throw Error('preform roundtrip ' + k)
}
const data = gzipSync(bytes, { level: 9 }),
  hash = createHash('sha256').update(data).digest('hex')
const drive = driveData(s, packed)
const output =
  [
    '{',
    '  "hash": "' + hash + '",',
    '  "turn": ' + turn + ',',
    '  "peak": ' + peak + ',',
    '  "drive": [',
    drive.map((row) => '    ' + JSON.stringify(row)).join(',\n'),
    '  ]',
    '}',
  ].join('\n') + '\n'
if (process.argv.includes('--proposal')) {
  writeFileSync(dataFile, data)
  writeFileSync('src/line/preform.json', output)
} else if (
  !readFileSync(dataFile).equals(data) ||
  readFileSync('src/line/preform.json', 'utf8') !== output
)
  throw Error('different packed trajectory')
console.log(data.length, hash, turn, peak)
