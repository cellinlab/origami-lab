import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { field, inner, outer, support, spineHeight, witness } from '../../src/physics/feed.ts'
import report from '../../src/physics/feed.json' with { type: 'json' }
import { neck } from '../../src/physics/wrap.ts'
import { gauge } from '../../src/physics/prefold.ts'
import { trackLayers } from './order.ts'

// Necessary condition for a monotone 180-degree, unit-arclength normal
// bend with the same support and a regular enclosing slab. See specs/FEED.md.
// At a flat ply a material line along b has one common reference length
// at both depths. Their current length ratio cannot exceed (1+e)/(1-e).
export function closureBound() {
  const { pitch, limit } = report
  const cross = neck(pitch, true)
  const limitB = (r: number) => {
    const plane = cross.ring(r)
    return plane.at(plane.cuts[1]).b
  }
  const end = limitB(inner)
  if (!(
    limitB(outer) < -support &&
    end > 0 &&
    end < support &&
    cross.ring(inner).at(0).b >= support &&
    cross.ring(outer).at(0).b <= -support
  ))
    throw Error('revise support bounds')
  const h = gauge / 2,
    z = 3.5 * pitch
  const slab = z + h
  const restricted = z + h / limit
  const tailAngle = (support - end) / slab
  if (tailAngle >= Math.PI) throw Error('unrestricted angular tail')
  // The remaining turn can have radius as small as the slab half-height.
  const rise = restricted * (1 + Math.cos(tailAngle)) + slab * (1 - Math.cos(tailAngle))
  return { end, slab, restricted, tailAngle, rise }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = field(new Uint8Array(readFileSync('public/physics/feed.bin')).buffer)
  console.log({
    order: trackLayers(data),
    dense: trackLayers(data, 100),
    mark: witness(data, 1).distance,
    height: spineHeight(1),
    bound: closureBound(),
  })
}
