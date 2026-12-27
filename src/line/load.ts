import { decodePetal, retained } from '../physics/petal.ts'
import { decodeKami } from '../physics/kami.ts'
import kami from '../physics/kami.json' with { type: 'json' }
import src from '../physics/relieve.json' with { type: 'json' }
import { verifyHash } from '../physics/playback.ts'
export async function loadMotion() {
  async function get(name: string, hash: string) {
    const res = await fetch('./physics/' + name + '.bin')
    if (!res.ok) throw Error(name)
    const bytes = await res.arrayBuffer()
    await verifyHash(bytes, hash)
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer()
  }
  const [base, tail, gather, relief, edits] = await Promise.all([
    get('petal', src.hash),
    get('retained', src.tail),
    get('gather', src.gather),
    get('relieve', src.relief),
    get('kami', kami.hash),
  ])
  return decodeKami(decodePetal(retained(base, tail), gather, relief), edits)
}
