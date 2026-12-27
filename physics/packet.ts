// Reproducible transverse histories for the local controls. Sampled data
// are for comparison only. The cone argument in specs/PACKET.md covers
// all intermediate angles and all points through the thickness.
import { createHash } from 'node:crypto'
import { footprint, packet } from '../src/physics/packet.ts'
import { gauge } from '../src/physics/prefold.ts'

const digest = createHash('sha256')
for (const step of [9, 17] as const) {
  const g = footprint(step)
  const a = step === 9 ? g.length / 2 : g.best
  const trial = packet(step, a, Math.PI)
  console.log({
    step,
    a,
    plies: g.plies,
    longest: g.maxChord,
    noGapHalfTurn: g.needed,
    available: [trial.minus, trial.plus],
    required: trial.needed,
    outerAngle: (180 * trial.turn) / Math.PI,
    fits: trial.fits,
  })
  for (let j = 0; j <= 360; j++) {
    const s = packet(step, a, (Math.min(j, 360 - j) * Math.PI) / 180)
    for (let i = 0; i < g.plies; i++) {
      const { at } = s.layer(i)
      for (let k = 0; k <= 64; k++) {
        const b = ((k - 64) * s.minus + k * s.plus) / 64
        for (const z of [-gauge / 2, 0, gauge / 2]) {
          const { x, y } = at(b, z)
          digest.update([step, j, i, k, z, x, y].map((x) => Math.round(x * 1e8)).join(',') + '\n')
        }
      }
    }
  }
}
console.log('Section history SHA-256', digest.digest('hex'))
