import { probeRig, rodHome } from './probe.ts'
import { formRig, formAt } from './preform.ts'
import { crossing } from './check.ts'
import { machine, type Part } from './machine.ts'
import { path, gatherStart, gatherEnd, d } from './cycle.ts'
import { rig, program, type Block } from './leaf.ts'
import { travel as f, gatherAt, gatherRig, type GatherSpline, type Gather } from './gather.ts'
import { kamiGauge } from '../physics/kami.ts'
import { Vector3 } from 'three'

const h = kamiGauge / 2
// The bounds on the two face metrics and the injectivity certificate for
// these specific poles must be regenerated before running this sweep.
function speed(s: GatherSpline, k: number) {
  let v = 0
  for (let i = k; i < k + 3; i++) {
    const a = s.times[i],
      b = s.times[i + 1]
    for (let j = 0; j < a.length; j += 3)
      v = Math.max(v, (a[j] - b[j]) ** 2 + (a[j + 1] - b[j + 1]) ** 2 + (a[j + 2] - b[j + 2]) ** 2)
  }
  return Math.sqrt(v) + 1e-8
}
function box(p: Block, pad = 0): Part {
  const c = Math.abs(Math.cos(p.roll)),
    s = Math.abs(Math.sin(p.roll)),
    [x, y, z] = p.size
  return { ...p, size: [x, c * y + s * z + 2 * pad, c * z + s * y + 2 * pad] }
}
function hold(q: Gather) {
  if (q.t > 5 && q.t <= 22 && (!q.front.hold || (q.t <= 12 && !q.rear.hold)))
    throw Error('A04 support')
  if (q.t > 22 && q.t <= 27 && !q.receiver.hold) throw Error('B09 support')
  if (q.receiver.hold && (q.receiver.y !== f.lowerY || q.z !== d.deck + f.datum || q.x !== 0))
    throw Error('B09 misaligned')
  if (q.t >= 16 && q.rear.hold) throw Error('rear release')
  if (q.t >= 19 && Math.abs(q.front.angle) > 1e-7 && q.t <= 22) throw Error('opening alignment')
  for (const arm of [q.front, q.rear]) {
    const u = arm.y * arm.s
    if (!(u <= 147 && u + 178 >= 167 && arm.z >= 47 && arm.z <= 175))
      throw Error('slide overrun ' + q.t)
  }
}
export function checkGather(spline: GatherSpline, park = rodHome, idle: Part[] = []) {
  const home = gatherRig(gatherAt(0, spline)).map((a) => box(a)),
    leaf = rig(program[0]).map((a) => box(a))
  let pairs = 0,
    intervals = 0,
    cells = 0,
    seal = 0
  let minZ = Infinity
  function reject(a: Part, b: Part, c: Part, e: Part, t: number) {
    pairs++
    if (crossing(a, b, c, e)) throw Error([t, a.id, b.id].join(' '))
  }
  // Outside A04 the stages are parked. A03's only mechanism near the
  // main bed is the shuttle (all other moving parts are left of x=-460).
  for (let i = 1; i < path.length; i++) {
    if (i > gatherStart && i <= gatherEnd) continue
    const a = machine(path[i - 1]),
      b = machine(path[i])
    for (const p of home) for (let j = 0; j < a.length; j++) reject(p, a[j], p, b[j], i)
  }
  for (let i = 1; i < program.length; i++) {
    const a = rig(program[i - 1]),
      b = rig(program[i])
    for (const p of home)
      for (let j = 0; j < a.length; j++) if (a[j].group === 'shuttle') reject(p, a[j], p, b[j], i)
  }
  const mid = new Float64Array(112 * 112 * 3),
    w = [1, 23, 23, 1]
  let last = -1
  function checkSkin(q: Gather, parts: Part[], end: Part[], r: number, dx: number, dz: number) {
    const { net } = q.chart
    if (q.k !== last) {
      last = q.k
      let p = 0
      for (let i = 0; i < 112; i++)
        for (let j = 0; j < 112; j++) {
          let x = 0,
            y = 0,
            z = 0
          for (let u = 0; u < 4; u++)
            for (let v = 0; v < 4; v++) {
              const k = 3 * ((i + u) * 115 + j + v),
                a = w[u] * w[v]
              x += a * net[k]
              y += a * net[k + 1]
              z += a * net[k + 2]
            }
          mid[p++] = x / 2304
          mid[p++] = y / 2304
          mid[p++] = z / 2304
        }
    }
    // Each material cell is contained in a ball by the proven bound
    // on the chart differential. Include thickness and time variation.
    const pad = (1.02 * 75 * Math.SQRT2) / 112 + h + r + 1e-6
    const c = Math.cos(q.rx),
      s = Math.sin(q.rx)
    const obstacles = parts
      .map((p, j) => {
        const b = end[j],
          [x, y, z] = p.center
        const a = b.center[0] - dx - x,
          l = b.center[1] - y,
          o = b.center[2] - dz - z
        return {
          id: p.id,
          x: x + a / 2,
          y: y + l / 2,
          z: z + o / 2,
          X: (Math.abs(a) + Math.max(p.size[0], b.size[0])) / 2 + pad,
          Y: (Math.abs(l) + Math.max(p.size[1], b.size[1])) / 2 + pad,
          Z: (Math.abs(o) + Math.max(p.size[2], b.size[2])) / 2 + pad,
        }
      })
      .filter(
        (p) =>
          Math.abs(p.x - q.x) < p.X + 112 &&
          Math.abs(p.y) < p.Y + 112 &&
          p.z - p.Z < q.z + 112 &&
          p.z + p.Z >= d.deck,
      )
    for (let i = 0; i < mid.length; i += 3) {
      const x = q.x + mid[i],
        y = mid[i + 1] * c - mid[i + 2] * s,
        z = q.z + mid[i + 1] * s + mid[i + 2] * c
      minZ = Math.min(minZ, z + Math.min(0, dz) - pad - d.deck)
      for (const p of obstacles)
        if (Math.abs(x - p.x) < p.X && Math.abs(y - p.y) < p.Y && Math.abs(z - p.z) < p.Z)
          throw Error(['paper', q.t, p.id, x, y, z, pad].join(' '))
    }
    cells += 112 ** 2
  }
  const stops = path.filter((q) => q.gather !== undefined)
  const idleForm = formRig(formAt(0)).concat(probeRig(park), idle)
  const route = (i: number) => machine(stops[i]).concat(leaf, idleForm)
  const knotSpeed = Array.from({ length: f.spans }, (_, i) => speed(spline, i))
  for (let step = 0; step < stops.length - 1; step++) {
    const fold = step >= 6 && step < 11,
      flip = step === 16 || step === 17
    const swing = [1, 14, 24].includes(step)
    const nonlinear = fold || flip || swing
    const n = fold ? 25 * 4 : flip ? 100 : swing ? 56 : step === 20 || step === 23 ? 2 : 1
    const line = route(step),
      next = route(step + 1)
    for (let j = 0; j < n; j++) {
      intervals++
      const q = gatherAt(step + (nonlinear ? (j + 0.5) / n : j / n), spline)
      const e = nonlinear ? q : gatherAt(step + (j + 1) / n, spline)
      hold(q)
      hold(e)
      // A derivative of a uniform cubic spline is a convex combination
      // of adjacent pole differences. Rx is rigid. For the final turn
      // check that every pole fits the assumed radius.
      if (flip && j === 0) {
        for (let k = 0; k < q.chart.net.length; k += 3)
          if (Math.hypot(q.chart.net[k + 1], q.chart.net[k + 2]) > 112) throw Error('turn radius')
      }
      const angle = fold
        ? (25 * f.inc) / (2 * n)
        : flip
          ? (125 * f.inc) / (4 * n)
          : swing
            ? Math.PI / (2 * n)
            : 0
      const rr = fold
        ? (knotSpeed[Math.floor(q.k)] * 25) / (2 * n) + angle * 3.6 * (f.lift - 5 - h)
        : flip
          ? 112 * angle
          : 0
      // Rigid movement of the tool includes the pivot and lever radius.
      // During a fold the normal offset at the grip may vary by 2h.
      const pad = rr + (fold ? 2 * h : 0) + angle * (swing ? 46 : 91)
      const swept = (p: Block) =>
        box(p, /guide|carriage|track|A04-seat|A04-tongue/.test(p.id) ? 0 : pad)
      const first = gatherRig(q).map(swept),
        second = nonlinear ? first : gatherRig(e).map(swept)
      const a = first.concat(line),
        b = second.concat(next)
      for (const [i, p] of first.entries()) {
        for (let k = i + 1; k < a.length; k++) {
          // Within a stage, parts occupy disjoint X intervals except
          // for the spindle's rigid fork and its two threaded rods.
          if (k < first.length && p.group === a[k].group && p.group !== 'track') continue
          reject(p, a[k], second[i], b[k], q.t)
        }
      }
      if (step >= 6 && step < 27) checkSkin(q, a, b, rr, e.x - q.x, e.z - q.z)
      // Flat, unrotated lift: intended contact with the tray. The
      // complete YZ interval of the rigid wands stays above both skins.
      if (step < 6) {
        const sheet = (g: Gather): Part => ({
          id: 'paper',
          group: 'sheet',
          center: [g.x, 0, g.z],
          size: [150 * Math.SQRT2, 150 * Math.SQRT2, 2 * h],
          paint: '',
          shape: 'box',
        })
        for (let i = 0; i < a.length; i++) reject(sheet(q), a[i], sheet(e), b[i], q.t)
      }
      if (q.t >= 5 && q.t <= 22) {
        for (const arm of [q.front, q.rear])
          if (arm.hold)
            for (const sign of [-1, 1]) {
              const center = q.point(sign * f.x, arm.s * f.y)
              const nose = new Vector3(
                arm.x + sign * f.x,
                arm.y + f.reach * Math.sin(arm.angle),
                arm.z - f.reach * Math.cos(arm.angle),
              )
              seal = Math.max(seal, nose.distanceTo(center))
            }
      }
    }
  }
  return { parts: home.length, intervals, pairs, cells, minZ, seal }
}
