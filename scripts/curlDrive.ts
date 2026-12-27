import { edgePoint, seatDepth, tipOnly, sideSite } from '../src/line/edgeCup.ts'
import { vertices } from '../src/line/skins.ts'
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
  const edges = knots.slice(tipOnly).map((_, k) => {
    const v = vertices(path.poles(k + tipOnly))
    const p = edgePoint(v, 1)
    const [i, j] = sideSite
    const at = 3 * (i + 225 * j)
    const cos = (v[at + 225 ** 2 * 3 + 2] - v[at + 2]) / kamiGauge
    if (!(cos >= Math.SQRT1_2)) throw Error('side cup tilt')
    const m = 3 * (112 + 225 * 224)
    const edge = -(v[m] + v[m + 225 ** 2 * 3]) / 2
    return [p.x, p.y, p.z - seatDepth, edge, (Math.acos(cos) * 180) / Math.PI]
  })
  return { path, drive: { hash, knots, edges } }
}
if (import.meta.main) {
  const { drive } = curlDrive(reverseSheet(lineSheet()))
  // Keep each axis tuple on one line so a change to one knot stays local.
  const rows = (values: number[][]) => values.map((row) => '    ' + JSON.stringify(row)).join(',\n')
  writeFileSync(
    'src/line/curl.json',
    `{
  "hash": "${drive.hash}",
  "knots": [
${rows(drive.knots)}
  ],
  "edges": [
${rows(drive.edges)}
  ]
}
`,
  )
  console.log(drive.edges[0], drive.edges.at(-1))
}
