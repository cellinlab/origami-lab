import { decodePetal, retained } from '../physics/petal.ts'
import { decodeKami } from '../physics/kami.ts'
import kami from '../physics/kami.json' with { type: 'json' }
import src from '../physics/relieve.json' with { type: 'json' }
import { verifyHash } from '../physics/playback.ts'
import { decodeReverse } from './reversePath.ts'
import spec from './reverse.json' with { type: 'json' }
export async function loadMotion(turning = false) {
  async function get(name: string, hash: string) {
    const res = await fetch('./physics/' + name + '.bin')
    if (!res.ok) throw Error(name)
    const bytes = await res.arrayBuffer()
    await verifyHash(bytes, hash)
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer()
  }
  const [base, tail, gather, relief, edits, reverse] = await Promise.all([
    get('petal', src.hash),
    get('retained', src.tail),
    get('gather', src.gather),
    get('relieve', src.relief),
    get('kami', kami.hash),
    turning ? get('reverse', spec.hash) : undefined,
  ])
  const sheet = decodeKami(decodePetal(retained(base, tail), gather, relief), edits)
  if (reverse) await verifyHash(sheet.poles(sheet.count).slice().buffer, spec.seed)
  return { sheet, reverse: reverse ? decodeReverse(sheet, reverse) : undefined }
}
