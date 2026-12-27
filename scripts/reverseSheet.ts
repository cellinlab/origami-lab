import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import type { Kami } from '../src/physics/kami.ts'
import { decodeReverse } from '../src/line/reversePath.ts'
import spec from '../src/line/reverse.json' with { type: 'json' }

export function reverseSheet(sheet: Kami) {
  const hash = (p: Buffer) => createHash('sha256').update(p).digest('hex')
  const bytes = readFileSync('public/physics/reverse.bin')
  if (hash(bytes) !== spec.hash || hash(Buffer.from(sheet.poles(sheet.count).buffer)) !== spec.seed)
    throw Error('stale continuation')
  return decodeReverse(sheet, Uint8Array.from(gunzipSync(bytes)).buffer)
}
