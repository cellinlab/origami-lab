import nets from './laminateSeat.json' with { type: 'json' }
import { materialShift, bow, seatIndex } from './seat.ts'
import type { Stage, Point } from './warp.ts'
import { h } from './warpLaw.ts'
const { abs, sin, cos, asin, PI, hypot, atan2 } = Math
export function chart(stage: Stage, L = 0.9) {
  if (stage.flow?.pitch !== 0.12 || !(L > 0) || !Number.isFinite(L))
    throw RangeError('unfitted slip section')
  const spans = arcs(stage)
  // Solve for slip per unit depth at prescribed curvature. The three
  // axial fields (-f,0,f) reduce to one strictly convex tridiagonal
  // problem. Both cut edges are pinned, the two internal interfaces
  // transmit shear but cannot open. L is a trial transfer length.
  function ring(r: number) {
    const init = spans.map((a) => a.offset + asin(a.delta / r))
    const x = [init[0]],
      ks = [0]
    for (let i = 1; i < init.length; i++) {
      // Refine the long straight runs adjacent to the folds.
      const count = i % 2 === 1 && (i <= 7 || i >= 15) ? 8 : 1
      for (let j = 1; j <= count; j++) {
        const w = 0.5 - 0.5 * cos((PI * j) / count)
        x.push((1 - w) * init[i - 1] + w * init[i])
        ks.push(spans[i].k)
      }
    }
    const n = x.length
    const a = new Float64Array(n),
      b = new Float64Array(n),
      f = new Float64Array(n)
    for (let j = 1; j < n; j++) {
      const len = (x[j] - x[j - 1]) * r
      if (!(len > 0)) throw Error('overlap ' + [r, j, len])
      const t = ks[j]
      b[j - 1] += 1 / len + len / (2 * L * L)
      b[j] += 1 / len + len / (2 * L * L)
      a[j] = -1 / len
      f[j - 1] += t
      f[j] -= t
    }
    f[0] = f[n - 1] = 0
    for (let j = 2; j < n - 1; j++) {
      const m = a[j] / b[j - 1]
      b[j] -= m * a[j]
      f[j] -= m * f[j - 1]
    }
    for (let j = n - 2; j >= 1; j--) f[j] = (f[j] - a[j + 1] * f[j + 1]) / b[j]
    return { x, f, ks }
  }
  // Keep a small, exact cache for through-thickness queries on one ring.
  let cached: ReturnType<typeof ring> | undefined,
    radius = NaN
  function relocate(p: Point, z: number, inv = false) {
    const { x, y } = p,
      r = hypot(x, y),
      t = atan2(y, x)
    if (z === 0) return p
    if (!Number.isFinite(t) || !(r > 0) || abs(z) > (2 * h) / 3 + 1e-12)
      throw RangeError('invalid layer coordinate')
    if (!cached || r !== radius) {
      cached = ring(r)
      radius = r
    }
    const a = cached
    for (let i = 1; i < a.x.length; i++) {
      const beta = a.x[i] + (inv ? 0 : (z * a.f[i]) / r)
      if (beta < t && i + 1 < a.x.length) continue
      const alpha = a.x[i - 1] + (inv ? 0 : (z * a.f[i - 1]) / r)
      if (beta <= alpha) throw Error('cross')
      const w = (t - alpha) / (beta - alpha)
      const delta = (((1 - w) * a.f[i - 1] + w * a.f[i]) * z) / r
      const q = inv ? t + delta : t - delta
      return { x: r * cos(q), y: r * sin(q), z: p.z }
    }
    throw Error('chart')
  }
  return { ring, relocate }
}

// Fix a ply when computing either one-sided limit at an interface.
// Occupied volume and material coordinates on the middle ply are
// unchanged by this operation. The precrease uses its own fitted seat.
export function laminated(s: Stage, ply?: -1 | 0 | 1, c = chart(s)): Stage {
  const seat = s.seat?.shift
    ? { ...s.seat, shift: materialShift('full', seatIndex(s.frame), true, nets) }
    : s.seat
  return {
    ...s,
    seat,
    laminate: (p, inverse) => {
      const j = ply ?? (abs(p.z) <= h / 3 ? 0 : Math.sign(p.z))
      return c.relocate(p, j * ((2 * h) / 3), inverse)
    },
  }
}

// Use the same geometric tangencies for both transfer models.
export function arcs(stage: Stage) {
  if (stage.flow?.pitch !== 0.12) throw RangeError('unfitted slip section')
  // Discretise the angular direction on the undeformed corner, in mm.
  // The six side returns and the counterbend all have explicit tangencies.

  const spans: { offset: number; delta: number; k: number }[] = []
  function end(offset: number, delta: number, k = 0) {
    spans.push({ offset, delta, k })
  }
  end(-PI / 4, 0)
  function band(j: number) {
    const b = stage.zones[j],
      m = j < 3 ? -1 : 1
    const t = ((j - 3) * PI) / 16
    end(t, m * (b.lo + (m === 1 ? 0 : b.width)))
    end(t, m * (b.lo + (m === 1 ? b.width : 0)), b.angle / b.width)
  }
  for (let j = 0; j < 3; j++) band(j)
  const seam = stage.zones[3],
    w = seam.width / 2
  const { L: tip, M, N, r } = bow(24, 0.12)
  const t = Math.min(seatIndex(stage.frame) / 24, 1)
  const k = stage.frame >= 240 && stage.frame <= 408 ? 0 : seam.angle / seam.width
  end(0, -w)
  end(0, -N, k)
  end(0, -M, k - t / 0.14)
  end(0, -tip, k)
  end(0, tip, k + t / r)
  end(0, M, k)
  end(0, N, k - t / 0.14)
  end(0, w, k)
  for (let j = 4; j < 7; j++) band(j)
  end(PI / 4, 0)
  return spans
}
