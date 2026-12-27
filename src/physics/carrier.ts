import type { Reform } from './reform.ts'

export const carrierHash = '99dc02caf8c8cbaa5a9bc0ec288adc0bae6b0dc12dd43bb82bc85d5dea3a04c0'
export const carrierSlipHash = '92551c67d178adf18489e6c25a1034d7b2c58fc5e76a2bb579e3e5c36ab816a4'

// Derivatives include the 1/0.5 scale from the open chart to grid cells.
function weights(t: number) {
  const i = Math.floor(t),
    a = t - i,
    b = 1 - a
  return [
    (b * b * b) / 6,
    (4 - 6 * a * a + 3 * a ** 3) / 6,
    (4 - 6 * b * b + 3 * b ** 3) / 6,
    a ** 3 / 6,
    -b * b,
    3 * a * a - 4 * a,
    4 * b - 3 * b * b,
    a * a,
  ]
}
function surface(grid: Float64Array) {
  return (u: number, l: number, v: number): readonly [number, number, number] => {
    const a = weights(2 * u),
      b = weights(2 * l),
      i = Math.floor(2 * u),
      j = Math.floor(2 * l)
    if (i < -27 || i > 26 || j < -87 || j > 38) throw RangeError('outside carrier chart')
    let x = 0,
      y = 0,
      z = 0,
      ux = 0,
      uy = 0,
      uz = 0,
      lx = 0,
      ly = 0,
      lz = 0
    for (let h = 0; h < 4; h++) {
      const idx = i + h - 1
      const sign = Math.sign(idx)
      let k = (Math.abs(idx) * 129 + j + 87) * 3
      for (let d = 0; d < 4; d++, k += 3) {
        const p = grid[k],
          q = grid[k + 1],
          r = grid[k + 2] * sign,
          w = a[h] * b[d],
          s = a[h + 4] * b[d],
          t = a[h] * b[d + 4]
        x += w * p
        y += w * q
        z += w * r
        ux += s * p
        uy += s * q
        uz += s * r
        lx += t * p
        ly += t * q
        lz += t * r
      }
    }
    const nx = uy * lz - uz * ly,
      ny = uz * lx - ux * lz,
      nz = ux * ly - uy * lx
    const length = Math.hypot(nx, ny, nz)
    if (!(length > 1e-9)) throw Error('singular carrier')
    const m = (v + 0.126) / length
    return [x + m * nx, y + m * ny, z + m * nz]
  }
}
// A fixed chart in millimetres from the opened packet. u spans both
// sides of the spine and l runs along it. Orient the thickness vector
// by the cross product of the two exact spline partials.
const width = 129,
  n = 29 * width * 3
export function carrier(flow: Reform, bytes: ArrayBuffer, scale = 1): Reform {
  if (bytes.byteLength !== n * 12 * 4) throw Error('carrier grid size')
  const data = new DataView(bytes)
  const nets = Array.from({ length: 13 }, (_, step) => {
    const net = new Float64Array(n)
    for (let k = 0; k < n; k += 3) {
      const i = Math.floor(k / 3 / width),
        j = (k / 3) % width
      if (!step) net.set([0.126 * scale, (j - 88) / 2, i / 2], k)
      else
        for (let r = 0; r < 3; r++)
          net[k + r] = data.getInt32(4 * ((step - 1) * n + k + r), true) / 2 ** 21
      if (
        (i === 0 && net[k + 2]) ||
        Math.max(Math.abs(net[k]), Math.abs(net[k + 1]), Math.abs(net[k + 2])) > 80
      )
        throw Error('invalid carrier')
    }
    return net
  })
  // Interpolate four neighbouring fits at each integral playback knot.
  // CCD sweeps the resulting mesh vertices linearly between knots.
  function wrap(step: number) {
    if (!Number.isInteger(step) || step < 0 || step > 60) throw RangeError('bad turn')
    const t = step / 5
    if (Number.isInteger(t)) return surface(nets[t])
    const base = Math.max(0, Math.min(9, Math.floor(t) - 1))
    const result = new Float64Array(n)
    for (let k = base; k < base + 4; k++) {
      let weight = 1
      for (let j = base; j < base + 4; j++) if (j !== k) weight *= (t - j) / (k - j)
      for (let i = 0; i < n; i++) result[i] += nets[k][i] * weight
    }
    return surface(result)
  }
  return { ...flow, adaptive: true, wrap, plane: () => () => undefined }
}
