import { bearing, foldStation as f, grips, profile, sense, type LeafPose } from './leaf.ts'

// Quasi-static sensitivity only. Split at s=0 and apply a pure couple at
// the cut. The remaining resultant at the cut is assumed zero. Units mm,
// mN, mN.mm and kPa. No suction is credited outside the 6 mm bore.
export function leafLoad(q: LeafPose, moment = 1, pressure = 1, mu = 0.3, grammage = 65) {
  if (
    !q.leaves ||
    ![moment, pressure, mu, grammage].every(Number.isFinite) ||
    mu <= 0 ||
    pressure < 0 ||
    grammage <= 0
  )
    throw RangeError('leaf load')
  const W = ((grammage * 0.15 * 0.15) / 2) * 9.80665
  const diamond = q.fold < 2,
    extent = diamond ? 150 / Math.SQRT2 : 75
  const samples = 192
  return [-1, 1].map((side) => {
    let sum = 0,
      m = 0
    for (let i = 0; i < samples; i++) {
      const s = ((i + 0.5) * extent) / samples,
        weight = diamond ? extent - s : 75
      sum += weight
      m += weight * profile(q.angle, side * s).y
    }
    const y = m / sum
    const { angle, y: pin } = bearing(q, side),
      sin = Math.sin(angle),
      cos = Math.cos(angle)
    const centre = pin - f.pinDepth * sin
    const torque = W * (y - centre) + side * sense(q) * moment * 1000
    const shear = (W * sin) / grips.length
    const inertia = grips.reduce((sum, [, v]) => sum + v * v, 0)
    const preload = pressure * Math.PI * 3 ** 2
    const pads = grips.map(([, v]) => {
      const normal = (W * cos) / grips.length + (torque * v) / inertia
      const reserve = preload + normal - Math.abs(shear) / mu
      return { normal, shear, reserve }
    })
    const reserve = Math.min(...pads.map((p) => p.reserve))
    return {
      W,
      y,
      centre,
      angle,
      torque,
      pads,
      reserve,
      minPressure: Math.max(0, (preload - reserve) / (Math.PI * 9)),
    }
  })
}

// Before releasing the centre cup require reserve for every angle. Relative
// to an extended tangent, the curved strip contributes at most 2w times
// its mass fraction. Only the first w of each half lies inside the bend.
export function holdingThreshold(moment = 1, mu = 0.3, grammage = 65) {
  const w = (Math.PI * f.radius) / 2,
    W = ((grammage * 0.15 * 0.15) / 2) * 9.80665
  const lever = Math.max(
    ...[true, false].map((diamond) => {
      const extent = diamond ? 150 / Math.SQRT2 : 75
      const mass = diamond ? 1 - (1 - w / extent) ** 2 : w / extent
      return Math.abs(extent / (diamond ? 3 : 2) - f.reach) + 2 * w * mass + f.gauge / 2
    }),
  )
  const spread =
    Math.max(...grips.map(([, v]) => Math.abs(v))) / grips.reduce((sum, [, v]) => sum + v * v, 0)
  return (
    ((W / grips.length) * Math.hypot(1, 1 / mu) + (1000 * Math.abs(moment) + W * lever) * spread) /
    (9 * Math.PI)
  )
}
