// Recheck the decoded B07 motion on both the continuous normal-offset
// solid and the closed 224-grid mesh used by the web viewer.
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { unpackForm } from '../src/line/preformSheet.ts'
import { indices } from '../src/line/skins.ts'
import data from '../src/line/preform.json' with { type: 'json' }
import assert from 'node:assert/strict'
const dir = '.work/line/',
  bin = readFileSync('public/physics/preform.bin')
mkdirSync(dir, { recursive: true })
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
assert.equal(sha(bin), data.hash)
const sheet = unpackForm(Uint8Array.from(gunzipSync(bin)).buffer)
const { open, peak, last } = sheet
const times = [
  ...Array.from({ length: peak + 1 }, (_, i) => i),
  ...Array.from({ length: last - open + 1 }, (_, i) => i + open),
]
for (let i = 0; i <= peak; i++) assert.equal(sheet.poles(i), sheet.poles(open - i))
const exe = dir + 'B07-solid'
execFileSync('c++', [
  '-O3',
  '-std=c++20',
  '-ffp-contract=off',
  '-DJIN_KAMI',
  'physics/corner/check.cpp',
  '-o',
  exe,
])
const path = dir + 'B07.grid',
  faces = indices().all.array
const n = sheet.skin(0).length / 3
const rows: number[][] = []
// Write forward fold and test lift as two separate streams. Never connect
// a raised apex directly to an opened base just to form a single file.
const reports = []
for (const [name, list] of [
  ['fold', times.slice(0, peak + 1)],
  ['lift', times.slice(peak + 1)],
] as const) {
  const file = path + '.' + name
  const output = execFileSync(exe, ['--whole'], {
    input: Buffer.concat(
      list.map((k) =>
        Buffer.from(sheet.poles(k).buffer, sheet.poles(k).byteOffset, sheet.poles(k).byteLength),
      ),
    ),
  })
  const span = output
    .toString()
    .trim()
    .split('\n')
    .map((s) => s.trim().split(/\s+/).map(Number))
  assert.equal(span.length, list.length - 1)
  for (const [i, r] of span.entries()) {
    assert(
      r.length === 10 &&
        r.every(Number.isFinite) &&
        r[0] === i &&
        !r[1] &&
        r[3] >= 0.98 &&
        r[4] <= 1.02 &&
        r[5] === 1 &&
        r[6] === 1 &&
        r[8] >= 112 ** 2 &&
        !r[9],
      name + ' interval ' + i + ': ' + r,
    )
    rows.push(r)
  }
  writeFileSync(file, Buffer.from(new Uint32Array([n, faces.length / 3, span.length]).buffer))
  appendFileSync(file, Buffer.from(faces.buffer))
  for (const k of list) appendFileSync(file, Buffer.from(sheet.skin(k).buffer))
  reports.push({ name, spans: span.length, sha256: sha(readFileSync(file)) })
}
console.log(reports)
writeFileSync(dir + 'B07-solid.json', JSON.stringify({ hash: data.hash, reports, rows }))
