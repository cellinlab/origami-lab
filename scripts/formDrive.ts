import type { Kami } from '../src/physics/kami.ts'
import { type FormSheet, readSite } from '../src/line/preformSheet.ts'
import { fixture, contact, program } from '../src/line/handoff.ts'
import d from '../src/line/dimensions.json' with { type: 'json' }
export function driveData(s: Kami, sheet: FormSheet) {
  const { peak, open } = sheet
  const last = open + fixture.stop - fixture.first
  const path = program(s)
  if (sheet.last - open !== s.count - fixture.first) throw Error('B09 length')
  return Array.from({ length: peak + 2 + last - open }, (_, i) => {
    const k = i <= peak ? i : open + i - peak - 1
    if (k >= open + fixture.liftEnd - fixture.first) {
      const p =
        path.nodes[
          path.marks[4] +
            k -
            open -
            fixture.liftEnd +
            fixture.first +
            (k > open + fixture.liftEnd - fixture.first ? 1 : 0)
        ]
      if (p.k !== k - open + fixture.first) throw Error('B09 source')
      return [p.ballY, d.deck + p.ballZ, p.y, d.deck + p.z]
    }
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
