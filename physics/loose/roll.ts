import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync, appendFileSync, mkdirSync } from 'node:fs'
import { rollMesh } from '../../src/physics/rollMesh.ts'
import { axes, clearances, rollSteps } from '../../src/physics/rollBack.ts'
import { crossSection, R, over } from '../../src/physics/rollProfile.ts'
import { broad, broadSweep } from '../../src/physics/loose.ts'
import { perTurn } from '../../src/physics/sequence.ts'
import { kamiGauge as gauge } from '../../src/physics/kami.ts'
import { screen } from '../../src/physics/prefold.ts'

const { PI, min, max, abs, sin, cos, hypot, sqrt } = Math
const base = broad(perTurn),
  centerR = (base.w0 * 2) / PI
const local = 4,
  pad = 1e-7
type Point = { v: number; d: number }
type Curve = (x: number) => Point

// On the midsurface at each knot the section has unit speed. The
// distance between two interval centers through a linear sweep is the
// minimum norm of an affine vector. Subtract both material half-widths
// and both skin offsets, including the intermediate thickness chord.
export function section(A: Curve, B: Curve, lo: number, hi: number) {
  let pairs = 0,
    depth = 0
  function box(l: number, h: number) {
    const c = (l + h) / 2
    return { l, h, r: (h - l) / 2, x: A(c), y: B(c) }
  }
  type Box = ReturnType<typeof box>
  function visit(p: Box, q: Box, i: number) {
    if (max(p.h - q.l, q.h - p.l) <= local) return
    depth = max(depth, i)
    pairs++
    const x = p.x.v - q.x.v,
      y = p.x.d - q.x.d
    const u = p.y.v - q.y.v - x,
      v = p.y.d - q.y.d - y
    const t = min(1, max(0, -(x * u + y * v) / (u * u + v * v || 1)))
    if (hypot(x + t * u, y + t * v) > p.r + q.r + gauge + pad) return
    if (i >= 42) throw Error('unresolved transverse pair ' + [p.l, q.l])
    if (p.r < q.r) [q, p] = [p, q]
    const mid = (p.l + p.h) / 2
    visit(box(p.l, mid), q, i + 1)
    visit(box(mid, p.h), q, i + 1)
  }
  const root = box(lo, hi)
  visit(root, root, 0)
  return { pairs, depth }
}

// For close pairs the two transverse Jacobian columns are a rotated
// diagonal pair, with entries in [1-q,1+q]. Use the middle angle as a
// fixed projection frame for all positions, depths and times on the chord.
function near(r: number, turn: number) {
  const a = (local / r + turn) * 0.5
  assert.ok(cos(a) - gauge / (2 * r) > 0)
}
// Before rotating a flank, the centre bend already has its final shape.
// Exclude the centre by either height (Z) or signed stack position (U).
// The active material starts at s=0. The upper bound 32 mm follows from
// radius <=63 and the material wedge of 45 degrees.
function guard(A: Curve, B: Curve, j: number) {
  const { nx, ny, start } = axes[j]
  const edge = base.w0 + (j ? -1 : 1) * base.mid
  assert.ok((63 * (nx + ny)) / Math.SQRT2 - start < 32)
  let count = 0
  function visit(l: number, h: number) {
    count++
    const m = (l + h) / 2,
      r = (h - l) / 2
    const p = A(m),
      q = B(m)
    // Y grows with v on the inner rim, then the wedge side takes over.
    const a = l + start
    const y = a < (3 * (nx + ny)) / Math.SQRT2 ? ny * a - nx * sqrt(9 - a * a) : a / (nx + ny)
    // Both bounds are affine in time. If the stack test is near the
    // boundary, test the intersection of the two affine lower bounds.
    const z0 = y - edge + ny * (p.v - r - h - (gauge / 2) * min(1, h / R))
    const z1 = y - edge + ny * (q.v - r - h - (gauge / 2) * min(1, h / R))
    // Every active point remains on its own side of the central symmetry plane.
    const u0 = -p.d - r - gauge,
      u1 = -q.d - r - gauge
    const f = (t: number) => max(z0 + t * (z1 - z0), u0 + t * (u1 - u0))
    const cross = (u0 - z0) / (z1 - z0 - u1 + u0)
    if (min(f(0), f(1), cross > 0 && cross < 1 ? f(cross) : Infinity, centerR + min(u0, u1)) > pad)
      return
    if (r < 1e-7) throw Error('unresolved central contact ' + [j, m, z0, z1, u0, u1])
    visit(l, m)
    visit(m, h)
  }
  visit(0, 32)
  return count
}

function center(t: number): Curve {
  const k = t / centerR
  return (s) => {
    const b = max(-base.w0, min(s, base.w0)),
      angle = k * b
    return k
      ? {
          v: sin(angle) / k + (s - b) * cos(angle),
          d: (2 * sin(angle / 2) ** 2) / k + (s - b) * sin(angle),
        }
      : { v: s, d: 0 }
  }
}
export function certify() {
  const c = broadSweep(gauge)[0],
    r = clearances()
  assert.ok(min(r.lower, c.min) >= 1 - screen && max(r.upper, c.max) <= 1 + screen)
  near(R, (PI + over) / rollSteps)
  near(centerR, PI / (2 * perTurn))
  let pairs = 0,
    depth = 0,
    boxes = 0
  for (let k = 0; k < perTurn + rollSteps; k++) {
    const i = k - perTurn
    const A = i < 0 ? center(k / perTurn) : crossSection(i / rollSteps)
    const B = i < 0 ? center((k + 1) / perTurn) : crossSection((i + 1) / rollSteps)
    const result = section(A, B, -64, i < 0 ? 64 : 32)
    pairs += result.pairs
    depth = max(depth, result.depth)
    if (i >= 0) boxes += guard(A, B, 0) + guard(A, B, 1)
  }
  return { pairs, depth, boxes }
}

export function exportGrid() {
  const mesh = rollMesh()
  const dir = '.work/sequence/',
    file = dir + 'roll.grid'
  mkdirSync(dir, { recursive: true })
  const h = createHash('sha256')
  writeFileSync(file, Buffer.alloc(0))
  function put(array: Float32Array | Uint32Array) {
    const b = Buffer.from(array.buffer)
    appendFileSync(file, b)
    h.update(b)
  }
  put(new Uint32Array([mesh.count, mesh.faces.length / 3, mesh.steps]))
  put(new Uint32Array(mesh.faces))
  for (let i = 0; i <= mesh.steps; i++) put(mesh.frame(i))
  const hash = h.digest('hex')
  console.log(file, mesh.count, mesh.faces.length / 3, hash)
  assert.equal(hash, 'b61ce3131fb0d72fd34291c531e9e02e9e47cc5d2699f80055ac8d7a1224b185')
}
if (import.meta.main) {
  console.log(certify())
  exportGrid()
}
