// Coordinates in a plane normal to a crease. The second axis points
// towards the other flat, opposite to the original positive thickness.
const { PI, sin, cos, min } = Math
const defaultShoulder = 1.1
export const R = 1.87,
  over = 0.63,
  pitch = 0.084,
  shoulder = defaultShoulder
export const firstArc = (PI + over) * R + shoulder
const lastArc = over * R + shoulder
if (lastArc < 2 * shoulder) throw Error('insufficient length for easing')

// Cubic curvature ramp, then constant curvature, then a mirrored ramp.
// The end sections have zero moment and shear in a flat-rest elastic strip.
const weights = [0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362]
const nodes = [0.9602898564975363, 0.7966664774136267, 0.525532409916329, 0.1834346424956498]
export function arc(total: number, t: number, shoulder = defaultShoulder) {
  const length = total * R + shoulder,
    k = t / R
  const angle0 = total * t
  const rampAngle = (s: number) => {
    const x = s / shoulder
    return k * s * x * x * (1 - 0.5 * x)
  }
  function ramp(s: number) {
    let v = 0,
      d = 0
    for (let j = 0; j < 4; j++) {
      const a = rampAngle(0.5 * s * (1 - nodes[j])),
        b = rampAngle(0.5 * s * (1 + nodes[j]))
      v += weights[j] * (cos(a) + cos(b))
      d += weights[j] * (sin(a) + sin(b))
    }
    return { v: (v * s) / 2, d: (d * s) / 2, angle: rampAngle(s) }
  }
  const lead = ramp(shoulder)
  function left(s: number) {
    if (s < shoulder) return ramp(s)
    const q = (k * (s - shoulder)) / 2
    const len = q ? ((s - shoulder) * sin(q)) / q : s - shoulder
    return {
      v: lead.v + len * cos(lead.angle + q),
      d: lead.d + len * sin(lead.angle + q),
      angle: lead.angle + 2 * q,
    }
  }
  const middle = left(length / 2),
    a = cos(angle0),
    b = sin(angle0)
  const v = middle.v * (1 + a) + middle.d * b,
    d = middle.d * (1 - a) + middle.v * b
  return {
    length,
    v,
    d,
    angle: angle0,
    at(s: number) {
      if (s <= length / 2) return left(s)
      const r = left(length - s)
      return { v: v - r.v * a - r.d * b, d: d - r.v * b + r.d * a, angle: angle0 - r.angle }
    },
  }
}
function parts(t: number, angle = over, easing = shoulder) {
  const start = arc(PI + angle, t, easing),
    end = arc(angle, t, easing)
  const c = cos(start.angle),
    s = sin(start.angle)
  return { start, end, c, s }
}
function span(angle = over, easing = shoulder) {
  const { start, end, c, s } = parts(1, angle, easing)
  return (pitch - start.d - s * end.v + c * end.d) / s
}
export const slopeLength = span(),
  secondArc = firstArc + slopeLength,
  land = secondArc + lastArc
export function dimensions(angle = over, easing = shoulder) {
  const firstArc = (PI + angle) * R + easing,
    slopeLength = span(angle, easing),
    secondArc = firstArc + slopeLength,
    land = secondArc + angle * R + easing
  return { firstArc, slopeLength, secondArc, land }
}
export function crossSection(t: number, delta = over, easing = shoulder) {
  if (!(t >= 0 && t <= 1)) throw RangeError('turn fraction')
  const { firstArc, slopeLength, secondArc, land } = dimensions(delta, easing)
  const { start, end, c, s } = parts(t, delta, easing)
  const v1 = start.v + slopeLength * c,
    d1 = start.d + slopeLength * s
  const v2 = v1 + c * end.v + s * end.d,
    d2 = d1 + s * end.v - c * end.d
  return (u: number, z = 0) => {
    if (u <= 0 || !t) return { v: u, d: z, angle: 0 }
    let angle: number, v: number, d: number
    if (u < firstArc) {
      const q = start.at(u)
      angle = q.angle
      v = q.v
      d = q.d
    } else if (u < secondArc) {
      angle = start.angle
      v = start.v + (u - firstArc) * c
      d = start.d + (u - firstArc) * s
    } else if (u < land) {
      const q = end.at(u - secondArc)
      angle = start.angle - q.angle
      v = v1 + c * q.v + s * q.d
      d = d1 + s * q.v - c * q.d
    } else {
      angle = t * PI
      v = v2 + (u - land) * cos(angle)
      d = d2 + (u - land) * sin(angle)
    }
    return { v: v + z * sin(angle), d: -d + z * cos(angle), angle }
  }
}

// Kirchhoff strip in intrinsic arc coordinates. B is the bending
// stiffness of a single strip (force times length squared). Divide all
// forces and moments by B. Only a prescribed-shape equilibrium.
export function reaction(u: number, t = 1) {
  if (!(t >= 0 && t <= 1)) throw RangeError('turn fraction')
  let k = 0,
    dk = 0,
    ddk = 0
  const reverse = u >= secondArc
  const length = reverse ? lastArc : firstArc,
    h = reverse ? u - secondArc : u
  if (h > 0 && h < length) {
    const distance = min(h, length - h)
    const curvature = (reverse ? -t : t) / R
    if (distance >= shoulder) k = curvature
    else {
      const x = distance / shoulder
      k = curvature * x * x * (3 - 2 * x)
      dk = (curvature * 6 * x * (1 - x) * (h > length / 2 ? -1 : 1)) / shoulder
      ddk = (curvature * 6 * (1 - 2 * x)) / shoulder ** 2
    }
  }
  return { moment: k, shear: -dk, tension: -0.5 * k * k, pressure: ddk + 0.5 * k ** 3 }
}
