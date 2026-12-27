import { cases, ticks } from '../../src/physics/wrapMesh.ts'
import { probe, stack } from '../../src/physics/wrapProbe.ts'
import { screen } from '../../src/physics/prefold.ts'
const table = cases.map(({ name, trial, step }, i) => {
  const p = probe(i, ticks)
  return {
    name,
    width: trial.width,
    rotation: (180 * p.turn) / Math.PI,
    spine: (180 * p.deflection) / Math.PI,
    old: p.old,
    outer: p.elongation,
    tail: p.tailStretch,
    ...(step === 17
      ? { ...stack(trial.pitch), initial: probe(i, 0).diameter, spread: p.diameter }
      : {}),
  }
})
console.table(table)
// A kinematic proxy for the near/far tangent ratio (Francis et al.,
// Mech. Sci. 2013, Eq. 1 and Table 2). Equal half-widths, material
// locations +/-1 and +/-20 mm. This does not replicate fixture contact.
const width = cases[0].trial.width
const { PI } = Math
const ratio = (w: number) => Math.min(1, 2 / w) / Math.min(1, 40 / w)
console.table(
  [0.34, 0.27, 0.26].map((index, i) => ({
    fixtureDegrees: 30 * (i + 1),
    reported: index,
    referenceWidth: 2 / index,
    proxyAtPetalWidth: ratio(width),
    proxyAt50um: ratio((PI * 0.05) / (2 * screen)),
  })),
)
if (
  process.argv.includes('--accept') &&
  table.some((row) => Math.max(row.old, row.outer, row.tail) > screen + 1e-9)
) {
  console.error('FAIL: excessive deformation in the neck. No full-sheet or material acceptance.')
  process.exitCode = 1
}
