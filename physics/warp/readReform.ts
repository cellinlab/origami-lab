import {
  balanceHash,
  balanceSlipHash,
  relaxSlipHash,
  spaced,
  spaceHash,
  spaceSlipHash,
} from '../../src/physics/space.ts'
import { carrier, carrierHash, carrierSlipHash } from '../../src/physics/carrier.ts'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { interply, interplyHash } from '../../src/physics/interply.ts'
import { reform, digest } from '../../src/physics/reform.ts'
import feed from '../../src/physics/feed.json' with { type: 'json' }
function read(name: string, hash: string) {
  const b = readFileSync('public/physics/' + name + '.bin')
  if (createHash('sha256').update(b).digest('hex') !== hash)
    throw Error('changed ' + name + ' data')
  return Uint8Array.from(b).buffer
}
export function loadSlip() {
  return interply(read('interply', interplyHash))
}
export function loadFlow() {
  return reform(read('feed', feed.hash), read('reform', digest))
}

export function loadCarrier() {
  return carrier(loadFlow(), read('carrier', carrierHash))
}
export function loadCarrierSlip() {
  return interply(read('carrierSlip', carrierSlipHash), false)
}

export function loadSpace(balance = false) {
  if (balance) return spaced(loadFlow(), read('balance', balanceHash))
  return spaced(loadFlow(), read('space', spaceHash))
}

export function loadSpaceSlip(balance = false, relax = false) {
  if (relax) {
    if (!balance) throw Error('relaxed slip requires the balanced shape')
    return interply(read('relaxSlip', relaxSlipHash), false)
  }
  if (balance) return interply(read('balanceSlip', balanceSlipHash), false)
  return interply(read('spaceSlip', spaceSlipHash), false)
}
