import { readFileSync } from 'node:fs'
import { field, curvature, knots } from '../../src/physics/feed.ts'
import { gauge, screen } from '../../src/physics/prefold.ts'
import report from '../../src/physics/feed.json' with { type: 'json' }
import {
  assembly,
  readLabel,
  surfaceLine,
  pressing,
  pressSteps,
  windowA,
  windowB,
} from '../../src/physics/sequence.ts'
const data = field(new Uint8Array(readFileSync('public/physics/feed.bin')).buffer)
const { abs, hypot } = Math
const end = knots + pressSteps

// Area-weight the sum of the two squared principal strains by undeformed
// area, on both skins. This is a distortion measure, not elastic energy.
function sample(step: number, slip: boolean, sign: number, n: number, e: number) {
  const { scale } = pressing(step)
  const label = (x: number, y: number) => readLabel(data, x, y, sign, 1, slip ? scale : 1)
  let shortening = 0,
    extension = 0,
    total = 0,
    area = 0
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 2 * n; j++) {
      const a = windowA[0] + ((windowA[3] - windowA[0]) * (i + 0.5)) / n,
        b = windowB * ((j + 0.5) / n - 1)
      const p = label(a, b),
        u = label(a + e, b),
        v = label(a, b + e)
      const x = (u.x - p.x) / e,
        y = (u.y - p.y) / e,
        r = (v.x - p.x) / e,
        s = (v.y - p.y) / e
      const d = x * s - y * r
      if (!(sign * d > 0.1)) throw Error('invalid label map')
      for (const skin of [-gauge / 2, gauge / 2]) {
        // F = diag(1,1-z*kappa) * inverse(D label)
        const z = sign * (3.5 * report.pitch + skin),
          q = 1 - (z * curvature(b / scale)) / scale
        const X = s / d,
          Y = -r / d,
          R = (-q * y) / d,
          S = (q * x) / d
        const f = hypot(X + S, Y - R),
          g = hypot(X - S, Y + R)
        const l = 1 - abs(f - g) / 2,
          h = (f + g) / 2 - 1
        shortening = Math.max(l, shortening)
        extension = Math.max(h, extension)
        total += (l * l + h * h) * abs(d)
        area += abs(d)
      }
    }
  return { rms: Math.sqrt(total / area), shortening, extension }
}

const old = Math.max(...assembly(48).strains)
let worst = old
for (const i of [0, 1, 12, 18, 24]) {
  const step = knots + i
  const { rise, scale } = pressing(step)
  const held = surfaceLine(data, step, false),
    slip = surfaceLine(data, step)
  console.log({ step, rise, scale, held, slip })
}
for (const [n, eps] of [
  [24, 1e-5],
  [48, 1e-5],
  [48, 1e-6],
  [96, 1e-6],
]) {
  for (const sign of [1, -1]) {
    const held = sample(end, false, sign, n, eps)
    const slip = sample(end, true, sign, n, eps)
    if (!(slip.rms < held.rms)) throw Error('no RMS improvement')
    worst = Math.max(worst, slip.shortening, slip.extension)
    console.log({ n, eps, sign, held, slip })
  }
}
for (let i = 18; i <= 24; i++)
  for (const sign of [1, -1]) {
    const held = sample(knots + i, false, sign, 24, 1e-6)
    const slip = sample(knots + i, true, sign, 24, 1e-6)
    if (!(slip.rms < held.rms)) throw Error('intermediate regression')
  }
console.log({ screen, old, worst })
if (process.argv.includes('--accept') && !(worst <= screen)) {
  console.error('Rejected: excess surface strain on the original returns and during pressing.')
  process.exitCode = 1
}
