import type { Kami } from '../src/physics/kami.ts'
import { type FormSheet, readSite } from '../src/line/preformSheet.ts'
import { fixture, contact } from '../src/line/handoff.ts'
import d from '../src/line/dimensions.json' with { type: 'json' }
export function driveData(s: Kami, sheet: FormSheet) {
  const { peak, open, last } = sheet
  return Array.from({ length: peak + 2 + last - open }, (_, i) => {
    const k = i <= peak ? i : open + i - peak - 1
    const net = sheet.skin(k),
      side = readSite(net, 'right'),
      top = readSite(net, 'crown'),
      low = readSite(net, 'prop')
    if (k >= open) {
      const p = contact(s, k - open + fixture.first),
        h = fixture.cup - fixture.compression
      top.y = p.upper.y + h * p.ny
      top.z = d.deck + p.upper.z + h * p.nz - fixture.cup
    }
    return [side.x, side.y, side.z, top.y, top.z, low.z]
  })
}
