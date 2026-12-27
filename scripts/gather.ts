import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Vector3 } from 'three'
import {
  gatherAt,
  gatherRig,
  decodeGather,
  travel,
  gatherTimeline,
  handover,
  receiverLoad,
} from '../src/line/gather.ts'
import { checkGather } from '../src/line/gatherCheck.ts'
import { collapseBytes, expandSquare } from '../src/physics/square.ts'
import { fixture } from '../src/line/handoff.ts'
import { lineSheet } from './lineSheet.ts'
import report from '../src/physics/square.json' with { type: 'json' }

export function exportGather() {
  const dir = '.work/line/',
    save = (name: string, value: unknown) =>
      writeFileSync(dir + 'A04-' + name, typeof value === 'string' ? value : JSON.stringify(value))
  mkdirSync(dir, { recursive: true })
  const data = Uint8Array.from(readFileSync('public/physics/square.bin')).buffer
  const sha = (buf: ArrayBuffer) => createHash('sha256').update(new Uint8Array(buf)).digest('hex')
  if (sha(data) !== report.hash) throw Error('A04 baseline')
  const buf = expandSquare(collapseBytes(data))
  writeFileSync(dir + 'A04.bin', new Uint8Array(buf))
  execFileSync('c++', [
    '-O3',
    '-std=c++20',
    '-ffp-contract=off',
    '-DJIN_KAMI',
    'physics/square/check.cpp',
    '-o',
    dir + 'A04-check',
  ])
  const log = execFileSync(dir + 'A04-check', [dir + 'A04.bin', '0.07', '5'], { encoding: 'utf-8' })
  const checks = log
    .trim()
    .split('\n')
    .map((row) => JSON.parse(row))
  if (
    checks.length !== 125 ||
    checks.some(
      (q, i) =>
        !q.room || !q.clear || q.unresolved || q.i !== i || q.lower < 0.98 || q.upper > 1.02,
    )
  )
    throw Error('A04 check')
  save('skin.json', checks)
  const s = decodeGather(data),
    results = checkGather(s)
  const target = lineSheet().poles(fixture.first)
  const q = gatherAt(22, s),
    net = q.chart.net,
    axis = new Vector3(1, 0, 0)
  let seam = 0
  for (let i = 0; i < net.length; i += 3)
    seam = Math.max(
      seam,
      new Vector3()
        .fromArray(net, i)
        .applyAxisAngle(axis, q.rx)
        .distanceTo(new Vector3().fromArray(target, i)),
    )
  if (
    seam > 1e-9 ||
    travel.datum !== fixture.datum ||
    travel.lowerSeat !== fixture.lowerSeat ||
    travel.lowerY !== fixture.lowerY
  )
    throw Error('B09 mismatch')
  const stations = [0, 5, 9, 11, 17, 20, 22, 27]
  save(
    'layout.json',
    stations.map((t) => ({ t, parts: gatherRig(gatherAt(t, s)) })),
  )
  const columns = [
    'node,action,gate,frontX,frontY,frontZ,frontRx,frontHold,rearY,rearZ,rearRx,rearHold,seatY,seatHold,paperX,paperZ,paperRx,k',
  ]
  for (let t = 0; t <= 28; t++) {
    const count = t >= 6 && t < 11 ? 25 : t === 16 || t === 17 ? 50 : t === 20 || t === 23 ? 2 : 1
    for (let j = 0; j < count; j++) {
      const q = gatherAt(t + j / count, s),
        a = q.front,
        b = q.rear
      columns.push(
        [
          q.t,
          gatherTimeline[t + Number(j > 0)][0],
          j ? '' : gatherTimeline[t][1],
          a.x,
          a.y,
          a.z,
          a.angle,
          +a.hold,
          b.y,
          b.z,
          b.angle,
          +b.hold,
          q.receiver.y,
          +q.receiver.hold,
          ...(q.t <= 27 ? [q.x, q.z, q.rx, q.k] : ['', '', '', '']),
        ].join(','),
      )
    }
  }
  save('travel.csv', columns.join('\n') + '\n')
  const loads = Array.from({ length: 181 }, (_, i) => handover(gatherAt(16 + i / 90, s)))
  const peak = loads.reduce((a, b) => (a.need > b.need ? a : b))
  const audit = { receiver: receiverLoad(q), sha256: sha(buf), results, seam, peak, travel }
  save('report.json', audit)
  console.log(audit)
}
