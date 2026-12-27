import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { kamiGauge } from '../src/physics/kami.ts'
import { fixture } from '../src/line/probe.ts'
import { decodeCurl, support, type ReversePath } from '../src/line/reversePath.ts'
import { lineSheet } from './lineSheet.ts'
import { reverseSheet } from './reverseSheet.ts'

// Gauge and nose measured along the normal of the same material site.
// Local +Z points down after the 180° turnover.
export function curlDrive(back: ReversePath) {
  const bytes = readFileSync('public/physics/curl.bin')
  const path = decodeCurl(back, Uint8Array.from(gunzipSync(bytes)).buffer)
  const hash = createHash('sha256').update(bytes).digest('hex')
  const chart = (i: number) => new Vector3(0, (i / fixture.samples - 0.5) * 150 * Math.SQRT2, 0)
  const origin = back.at(0).frame(chart(fixture.samples)).center
  const radius = fixture.nose + kamiGauge * 0.5
  const knots = Array.from({ length: path.count + 1 }, (_, i) => {
    const pose = path.at(i / path.count)
    const { center, normal } = pose.frame(chart(support))
    if (-normal.z < 0.5 || Math.abs(center.x) + Math.abs(normal.x) > 1e-8)
      throw Error('inclination')
    const tip = pose.frame(chart(fixture.samples)).center
    const ball = center.addScaledVector(normal, -radius)
    return [ball.y, -ball.z, origin.z - tip.z, (Math.atan2(normal.y, -normal.z) * 180) / Math.PI]
  })
  return { path, drive: { hash, knots } }
}
if (import.meta.main) {
  const { drive } = curlDrive(reverseSheet(lineSheet()))
  writeFileSync('src/line/curl.json', JSON.stringify(drive, null, 2) + '\n')
  console.log(drive.knots[0], drive.knots.at(-1))
}
