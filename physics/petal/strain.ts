// Green strain in the normal extrusion X(u,v)+z n(u,v). Integrate the
// square exactly in z. The two surface coordinates use Gauss quadrature.
import { gauge } from '../../src/physics/prefold.ts'
import { span } from '../../src/physics/square.ts'
import type { Petal } from '../../src/physics/petal.ts'

const { sqrt } = Math
function gauss(order: number) {
  if (order === 2) return [-1, 1].map((s) => [s / sqrt(3), 1])
  if (order === 3)
    return [
      [-sqrt(0.6), 5 / 9],
      [0, 8 / 9],
      [sqrt(0.6), 5 / 9],
    ]
  if (order === 5) {
    const x = (s: number) => sqrt(5 + 2 * s * sqrt(10 / 7)) / 3
    const w = (s: number) => (322 - 13 * s * sqrt(70)) / 900
    return [
      [-x(1), w(1)],
      [-x(-1), w(-1)],
      [0, 128 / 225],
      [x(-1), w(-1)],
      [x(1), w(1)],
    ]
  }
  throw Error('Gauss order')
}

export function green(poles: Float64Array, order = 3, cells = 112, size = 150, thickness = gauge) {
  if (!(thickness > 0 && Number.isFinite(thickness))) throw RangeError('invalid thickness')
  const m = cells + 3,
    h = size / cells
  if (poles.length !== 3 * m * m || !(cells >= 1 && h > 0)) throw Error('invalid net')
  const basis = gauss(order).map(([x, w]) => {
    const t = (x + 1) / 2,
      { w: b, d } = span(t, cells)
    return {
      w: w / 2,
      b,
      d: d.map((v) => v / h),
      e: [1 - t, 3 * t - 2, 1 - 3 * t, t].map((v) => v / (h * h)),
    }
  })
  let membrane = 0,
    volume = 0
  const r = thickness / 2
  const dot = (a: number, b: number, c: number, d: number, e: number, f: number) =>
    a * d + b * e + c * f
  for (const s of basis)
    for (const t of basis) {
      const row = Array.from({ length: 16 }, (_, k) => {
        const i = Math.floor(k / 4),
          j = k % 4
        return {
          u: s.d[i] * t.b[j],
          v: s.b[i] * t.d[j],
          e: s.e[i] * t.b[j],
          f: s.d[i] * t.d[j],
          g: s.b[i] * t.e[j],
          offset: 3 * (i * m + j),
        }
      })
      for (let i = 0; i < cells; i++)
        for (let j = 0; j < cells; j++) {
          const o = 3 * (i * m + j)
          let ux = 0,
            uy = 0,
            uz = 0,
            vx = 0,
            vy = 0,
            vz = 0,
            ex = 0,
            ey = 0,
            ez = 0,
            fx = 0,
            fy = 0,
            fz = 0,
            gx = 0,
            gy = 0,
            gz = 0
          for (const { u, v, e, f, g, offset } of row) {
            const k = o + offset,
              x = poles[k],
              y = poles[k + 1],
              z = poles[k + 2]
            ux += u * x
            uy += u * y
            uz += u * z
            vx += v * x
            vy += v * y
            vz += v * z
            ex += e * x
            ey += e * y
            ez += e * z
            fx += f * x
            fy += f * y
            fz += f * z
            gx += g * x
            gy += g * y
            gz += g * z
          }
          const a = dot(ux, uy, uz, ux, uy, uz),
            b = dot(vx, vy, vz, vx, vy, vz),
            c = dot(ux, uy, uz, vx, vy, vz)
          const det = a * b - c * c
          if (!(det > 1e-10)) throw Error('collapsed patch')
          const len = sqrt(det),
            nx = (uy * vz - uz * vy) / len,
            ny = (uz * vx - ux * vz) / len,
            nz = (ux * vy - uy * vx) / len
          const E = dot(ex, ey, ez, nx, ny, nz),
            F = dot(fx, fy, fz, nx, ny, nz),
            G = dot(gx, gy, gz, nx, ny, nz)
          const A = 0.5 * (a - 1),
            B = 0.5 * (b - 1),
            C = 0.5 * c
          // Components of II * I^-1 * II / 2.
          const P = (b * E * E + a * F * F - 2 * c * E * F) / (2 * det)
          const Q = (b * F * F + a * G * G - 2 * c * F * G) / (2 * det)
          const T = (b * E * F + a * F * G - c * (E * G + F * F)) / (2 * det)
          const k0 = A * A + B * B + 2 * C * C
          const k2 = E * E + G * G + 2 * F * F + 2 * (A * P + B * Q + 2 * C * T)
          const k4 = P * P + Q * Q + 2 * T * T
          membrane += s.w * t.w * k0
          volume += s.w * t.w * (k0 + (k2 * r * r) / 3 + (k4 * r ** 4) / 5)
        }
    }
  return { membrane: sqrt(membrane) / cells, volume: sqrt(volume) / cells }
}

// Compare the same sheet, including all four corners, on both branches.
export function compare(path: Petal, prior: Petal, oldBest: number) {
  if (!path.fork) throw Error('no relief path')
  const at = (p: Petal, k: number) => {
    const a = p.poles(Math.floor(k)),
      b = p.poles(Math.ceil(k))
    const q = a.map((v, i) => v + (k % 1) * (b[i] - v))
    const coarse = green(q, 3)
    const fine = green(q, 5)
    for (const key of ['membrane', 'volume'] as const)
      if (Math.abs(coarse[key] - fine[key]) > 1e-5) throw Error('increase quadrature')
    return { frame: k, ...fine }
  }
  return { fork: at(path, path.fork), prior: at(prior, oldBest), end: at(path, path.count) }
}
