import type { Part } from './machine.ts'
import d from './dimensions.json' with { type: 'json' }
export const fixture = {
  datum: 36,
  lowerY: -32,
  lowerSeat: 24.5,
  length: 256,
  nose: 3.2,
  core: 2.65,
  padRadius: 3.35,
  reach: 120,
  sleeve: 10,
  shaft: 2,
  parkY: -78,
  first: 148,
  liftEnd: 162,
  stop: 384,
  samples: 224,
  uv: 18,
  cup: 8,
  compression: 0.55,
}

export const installedProbe = { ...fixture, sleeve: 12, reach: 50, clampHeight: 26, bolt: 9.5 }
// The independent bench parks the ball at -78. In the shared cell, the
// moving A04 column cuts across this shaft at Y=-157. Retract past it.
export const rodHome = { ballY: -180, ballZ: d.deck + 40 }
type Rod = typeof rodHome
// All heights in this function use the machine bed origin.
export function probeRig(q: Rod, installed = true) {
  const f = installed ? installedProbe : fixture
  const h = installed ? installedProbe.clampHeight : 24
  const extension = installed ? f.parkY - rodHome.ballY : 0
  const parts: Part[] = []
  function add(
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    l: number,
    h: number,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    parts.push({
      id: 'handoff-' + id,
      group: 'handoff',
      center: [x, y, z],
      size: [w, l, h],
      paint,
      shape,
    })
  }
  const cy = q.ballY - f.length,
    Z = q.ballZ
  if (cy - 16 < -359 - extension || cy + 16 > -179 || Z - h / 2 < 36 || Z + h / 2 > 160)
    throw Error('front carriage overhang')
  add('extension', 0, -269.5 - extension / 2, 8, 100, 189 + extension, 16, 'slate')
  add('track', -25, -269 - extension / 2, 21, 20, 180 + extension, 10, 'steel')
  add('slide', -25, cy, 31, 30, 32, 10, 'teal')
  add('column', -25, cy, 98, 20, 26, 124, 'ivory')
  add('motor', -25, cy, 171, 22, 24, 22, 'charcoal')
  add('carriage', -12.5, cy, Z, 5, 24, h, 'charcoal')
  add('clamp', 0, cy, Z, 20, 24, h, 'orange')
  for (const j of [-1, 1])
    for (const i of [-1, 1])
      add(
        'lock' + [i, j],
        11.5,
        cy + 6 * i,
        Z + (installed ? installedProbe.bolt : 8.6) * j,
        3,
        5.5,
        5.5,
        'steel',
        'bolt',
      )
  // The rod is socketed into the holder and has a smaller rigid core.
  add(
    'sleeve',
    0,
    (cy + 12 + q.ballY - f.reach) / 2,
    Z,
    f.sleeve,
    f.length - 12 - f.reach,
    f.sleeve,
    'charcoal',
    'wheel',
  )
  add('shaft', 0, q.ballY - (f.reach + f.nose) / 2, Z, 4, f.reach - f.nose, 4, 'steel', 'wheel')
  add('tip', 0, q.ballY, Z, 2 * f.nose, 2 * f.nose, 2 * f.nose, 'teal', 'ball')
  return parts
}

// s runs from the ball centre to the front face of the clamp. A
// distributed load starting at b contributes integral s(s-b)^2/2 ds.
// Bound the entire 18 mm insert and the embedded rod by a solid fill,
// retaining only the tube stiffness. SI forces, lengths in mm.
export function probeDeflection(
  force = 0.1,
  probe = installedProbe,
  ballGrams = 0.3,
  E = 200000,
  density = 7.85e-6,
) {
  const L = probe.length - 12,
    b = probe.reach,
    r = probe.shaft,
    R = probe.sleeve / 2
  if (
    !(
      force >= 0 &&
      ballGrams >= 0 &&
      E > 0 &&
      density > 0 &&
      b > 0 &&
      b + 18 < L &&
      R > 1 + r &&
      r > 0
    ) ||
    ![L, b, R, r, force, ballGrams, E, density].every(Number.isFinite)
  )
    throw RangeError('probe model')
  const J = (Math.PI * r ** 4) / 4,
    K = (Math.PI * (R ** 4 - (R - 1) ** 4)) / 4
  const w = Math.PI * density * 9.80665
  const rod = w * r * r,
    tube = w * (R * R - (R - 1) ** 2),
    fill = w * (R - 1) ** 2
  const B = (a: number) => (L - a) ** 4 / 8 + (a * (L - a) ** 3) / 6
  const compliance = (b ** 3 / J + (L ** 3 - b ** 3) / K) / (3 * E)
  const gravity =
    ((rod * b ** 4) / (8 * J) +
      (rod * (B(0) - b ** 4 / 8) + (tube - rod) * B(b) + fill * (B(b) - B(b + 18))) / K) /
      E +
    ((ballGrams * 9.80665) / 1000) * compliance
  const tip = force * compliance
  return { force, ballGrams, gravity, tip, total: gravity + tip, compliance }
}

// Frictionless spherical contact. Given an assumed upward load in mN,
// resolve the normal and the fore-aft reaction for the current inclination.
export function probeForce(vertical: number, tilt: number) {
  if (!Number.isFinite(vertical) || vertical < 0 || !(tilt >= 0 && tilt <= 60))
    throw RangeError('probe force')
  const angle = (tilt * Math.PI) / 180
  return { vertical, normal: vertical / Math.cos(angle), lateral: vertical * Math.tan(angle) }
}
