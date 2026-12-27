import { loadCarrier, loadCarrierSlip, loadFlow, loadSlip } from './readReform.ts'
import { history, fieldAt, type Stage } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { strain, middleChord, materialLine, type Ruler } from '../../src/physics/warpProbe.ts'
import { chordMap } from '../../src/physics/plyMap.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
import { director } from '../../src/physics/spineMesh.ts'

const adjust = process.argv.includes('--carrier')
const f = loadFlow(),
  slip = loadSlip()
const before = history(trials[1], f, 'limited', adjust ? slip : undefined)
const after = history(
  trials[1],
  adjust ? loadCarrier() : f,
  'limited',
  adjust ? loadCarrierSlip() : slip,
)
const maps = [before, after].map((s) => chordMap(s[468], adjust))
for (const m of maps) console.log(m.worst, m.over, m.count)
const lines: Ruler[] = [5, 1, 'rim', 'cross', ...maps.map((m) => m.worst.span)]
for (const s of [before, after]) {
  for (const l of lines) {
    const chord = middleChord(s[468], l)
    const curve = materialLine(s[468], l, true, 8192)
    const first = s.findIndex((v, i) => i >= 408 && middleChord(v, l).excess > 0)
    const hits = s.slice(408).map((st) => middleChord(st, l).distance)
    console.log(l, first, Math.max(...hits), chord.distance, curve.total, curve.peak)
  }
}
function grid(stage: Stage, ds: number) {
  const map = fieldAt(stage)
  const init = () => ({ n: 0, ok: 0, sum: 0, small: 1, big: 1, over: 0 })
  const rows = Array.from({ length: 6 }, init)
  let low, high
  // Centres in material coordinates, shifted from all fitting positions.
  for (let i = 0; i * ds < 63; i++)
    for (let j = 0; j < i; j++) {
      const x = (i + 0.5) * ds,
        y = (j + 0.5) * ds,
        r = Math.hypot(x, y)
      if (r < 3 || r > 63) continue
      const p = { x, y, z: 0 },
        v = strain(map, p),
        d = director(p)
      if (!(v.lo > 0 && v.det > 0 && Number.isFinite(v.hi))) throw Error('bad local map')
      const layer = Math.abs(d.n[2]) > 1 - 1e-9 ? Math.round(-d.point[2] / 0.084) : 4
      if (v.lo < rows[5].small) low = p
      if (v.hi > rows[5].big) high = p
      for (const row of [rows[5], rows[layer]]) {
        row.n++
        if (v.lo >= 0.98 && v.hi <= 1.02) row.ok++
        if (v.lo < 0.9 || v.hi > 1.1) row.over++
        row.sum += (v.lo - 1) ** 2 + (v.hi - 1) ** 2
        row.small = Math.min(row.small, v.lo)
        row.big = Math.max(row.big, v.hi)
      }
    }
  console.log('spacing', ds, low, high)
  console.table(rows.map(({ sum, n, ...r }) => ({ ...r, n, rms: Math.sqrt(sum / n) })))
}
if (process.argv.includes('--grid'))
  for (const ds of [0.2, 0.1]) for (const s of [before, after]) grid(s[468], ds)
if (process.argv.includes('--scan')) console.log(scanBends(after, 409, 468))
if (process.argv.includes('--sweep')) {
  for (const viaMiddle of [false, true])
    for (const s of [before, after]) {
      let total = 0,
        over = 0,
        first = -1,
        peak = 0,
        at = -1
      for (const st of s.slice(408)) {
        const m = chordMap(st, viaMiddle)
        total += m.count
        over += m.over
        if (m.over && first < 0) {
          first = st.frame
          console.log('initial', m.worst)
        }
        if (st.frame === 468) console.log('terminal', m.over, m.worst)
        if (m.worst.distance > peak) {
          peak = m.worst.distance
          at = st.frame
        }
      }
      console.log({ viaMiddle, total, over, first, peak, at })
    }
  for (const l of lines.slice(0, 4)) {
    let min = 1,
      max = 1
    for (const st of after.slice(408)) {
      const parts = 8192,
        { points, peak } = materialLine(st, l, true, parts)
      for (let i = 1; i <= parts; i++)
        min = Math.min(min, (points[i].distanceTo(points[i - 1]) * parts) / (l === 5 ? 5 : 1))
      max = Math.max(max, peak)
    }
    console.log(l, min, max)
  }
}
