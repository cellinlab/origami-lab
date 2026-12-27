import { history } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { locate } from '../../src/physics/warpScan.ts'
for (const t of [null, ...trials]) {
  const f = history(t ?? trials[0])
  let total = 0,
    volume = Infinity,
    worst = 0,
    frame = 0
  for (let i = 0; i < f.length; i++) {
    const s = locate(f, i, !!t)
    total += s.count
    volume = Math.min(volume, s.det)
    if (s.deviation > worst) {
      worst = s.deviation
      frame = i
    }
  }
  console.log(t, total, volume, worst, frame)
}
