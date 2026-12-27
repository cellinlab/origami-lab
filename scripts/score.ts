import { Vector2, Vector3, Ray } from 'three'
import { writeFileSync } from 'node:fs'
import { lineSheet } from './lineSheet.ts'
import { reverseSheet } from './reverseSheet.ts'
import { vertices, indices } from '../src/line/skins.ts'
import { guides, margin, stylus, stages, totalLength, contactBounds } from '../src/line/score.ts'
import { stroke } from '../src/line/reversePath.ts'
import { rig } from '../src/line/turnover.ts'
import { fixture } from '../src/line/handoff.ts'
import { mm } from '../src/models/crane/pattern.ts'

// Cast vertically through a point on a real reverse-side guide. Retain every
// layer, including the back faces, and use the same diagonals as the player.
export function occlusion() {
  const guide = guides.find((g) => g.stage === 2 && g.a.y > 2 * mm - 1e-6 && g.b.x > 0)!
  const { x, y } = guide.a.clone().lerp(guide.b, 0.825)
  const net = vertices(reverseSheet(lineSheet()).poles(stroke))
  const node = (i: number) => new Vector3(-net[3 * i], net[3 * i + 1], rig.landZ - net[3 * i + 2])
  const n = fixture.samples,
    r = n / 2
  const u = r + ((x + y) * r) / (mm * 2),
    v = r + ((y - x) * r) / (mm * 2)
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j
  const w = (i + j) % 2 === 0 ? Math.min(a, b) : Math.max(a + b - 1, 0)
  const k = i + j * (n + 1)
  const p = node(k)
    .multiplyScalar(1 - a - b + w)
    .addScaledVector(node(k + 1), a - w)
    .addScaledVector(node(k + n + 1), b - w)
    .addScaledVector(node(k + n + 2), w)
  const ray = new Ray(new Vector3(p.x, p.y, 500), new Vector3(0, 0, -1))
  const faces = indices().all.array
  const hits: number[] = []
  const target = new Vector3()
  for (let t = 0; t < faces.length; t += 3) {
    if (
      ray.intersectTriangle(node(faces[t]), node(faces[t + 1]), node(faces[t + 2]), false, target)
    )
      hits.push(target.z)
  }
  hits.sort((a, b) => b - a)
  if (!hits.some((z) => Math.abs(z - p.z) < 1e-7)) throw Error('lost material point')
  return { stroke: guides.indexOf(guide) + 1, x, y, probe: p.toArray(), hits, cover: hits[0] - p.z }
}
export function exportScore() {
  const save = (name: string, contents: string) => writeFileSync('.work/line/A02-' + name, contents)
  const info = { stylus, contact: contactBounds(), totalLength, blocked: occlusion() }
  save('report.json', JSON.stringify(info, null, 2))
  const csv = ['stroke,step,startX,startY,endX,endY,length,minBorder']
  const xy = (p: Vector2) => p.x.toFixed(6) + ' ' + (-p.y).toFixed(6)
  const svg = guides.map(({ start, end, length, stage }, i) => {
    csv.push(
      [
        i + 1,
        stages[stage].steps,
        ...start.toArray(),
        ...end.toArray(),
        length,
        Math.min(margin(start), margin(end)),
      ].join(','),
    )
    return '<path id="guide-' + (i + 1) + '" d="M' + xy(start) + ' L' + xy(end) + '"/>'
  })
  save('paths.csv', csv.join('\n') + '\n')
  save(
    'map.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" width="230mm" height="230mm" viewBox="-115 -115 230 230">
  <title>A02 · 150 mm · 1:1 · XY</title>
  <g stroke-width=".23" fill="none">
   <rect x="-75" y="-75" width="150" height="150" transform="rotate(45)" stroke="#172d32"/>
   <g stroke="#00756e">
   ${svg.join('\n   ')}
   </g>
   <path stroke="#172d32" d="M-104 103v4m0-2h50m0-2v4"/>
  </g>
  <text font-size="4" x="-104" y="101">50 mm</text>
  </svg>`,
  )
  console.log(info)
}
