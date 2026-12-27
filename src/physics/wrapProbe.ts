import { bill, billSlope, mm } from '../models/crane/pattern.ts'
import { marks } from './marks.ts'
import { bore, end, neck, petalHalf, tip, type Base } from './wrap.ts'
import { cases, ticks } from './wrapMesh.ts'
import { gauge } from './prefold.ts'
const { abs, PI, max, atan2 } = Math

// Identical angular marks and material radii as the smooth corner model.
// The plotted distance is a spread, not an air gap.
export function groups(pitch: number) {
  const g = neck(pitch),
    list: Base[][] = []
  for (let i = 0; i <= 20; i++) {
    const r = bore + 0.4 * i,
      { at } = g.ring(r)
    for (let j = 0; j <= 20; j++)
      list.push(marks('neck', r, (10 + 4 * j) / 100).map(({ a, b }) => at(PI / 4 - atan2(b, a))))
  }
  return list
}
export function probe(index: number, k: number, list?: Base[][]) {
  const { step, trial } = cases[index]
  const bend = trial.bend(PI * (k / ticks))
  const shape = neck(trial.pitch)
  const back = step === 17 ? shape.ring(end).at(0) : { b: -petalHalf, z: 0 }
  const front = step === 17 ? shape.ring(bore).at(0) : { b: tip, z: 0 }
  const turn = bend.section(front.b, front.z).phi - bend.section(back.b, back.z).phi
  let diameter = 0
  if (step === 17) {
    const marks = list ?? groups(trial.pitch)
    for (const rays of marks) {
      let d = 0
      const p = rays.map(bend.map)
      p.forEach(({ x, y, z }, i) => {
        for (let j = 0; j < i; j++)
          d = max(d, (x - p[j].x) ** 2 + (y - p[j].y) ** 2 + (z - p[j].z) ** 2)
      })
      diameter += Math.sqrt(d)
    }
    diameter /= marks.length
  }
  // Concrete failure witnesses. One innermost cylindrical return, one
  // mid-arc point on the outer flat face, and shear in a far flat tail.
  const r = 18,
    ring = shape.ring(r),
    t = (ring.cuts[1] + ring.cuts[2]) / 2
  const paper = ring.at(-t, gauge / 2)
  const far = shape.ring(end),
    tail = far.at(-(far.cuts[1] + far.cuts[2]) / 2, gauge / 2)
  const arc = step === 17 ? bend.section(paper.b, paper.z) : bend.section(0, -gauge / 2)
  const shear = step === 17 ? abs(bend.section(tail.b, tail.z).shear) : 0
  return {
    diameter,
    turn,
    // On the central spine da/db is the oblique crease slope. Only
    // the component perpendicular to the crease rotates with phi.
    deflection: step === 17 ? 2 * Math.asin(Math.sin(turn / 2) / Math.hypot(1, billSlope)) : turn,
    old: trial.old,
    elongation: arc.u - 1,
    shear,
    upper: bend.hi - 1,
    tailStretch: (Math.hypot(2, shear) + shear) / 2 - 1,
  }
}

// A straight ray at the start, advected by the same map during the turn.
// Only count flat plies carrying the expected original sector. This is
// stricter than counting hits anywhere in the rounded edges.
export function stack(pitch: number) {
  const { q, pivotX, pivotY } = neck(pitch)
  const u = PI / 16
  let flat = 0,
    full = 0
  for (let i = 0; i <= 20; i++)
    for (let j = 0; j <= 20; j++) {
      const r = 6 + 0.4 * i,
        f = (0.1 + 0.04 * j) * u,
        x = pivotX + r * Math.sin(f),
        y = pivotY + r * Math.cos(f) - bill * mm
      if (x <= 0 || y * Math.tan(u) <= x) continue
      const angles = q.map(([a, b]) => ({
        radius: Math.hypot(x - a, y - b),
        angle: Math.atan2(x - a, y - b),
      }))
      if (angles.some(({ radius }) => radius < bore || radius > end)) continue
      flat++
      if (angles.every(({ angle }) => angle > 0 && angle < u)) full++
    }
  return { flat, full }
}

// Exact transverse section y = pivotY of the *straight* neck. The axes
// on the right are oblique, so those semicircles cut as half ellipses.
export function cut(pitch: number) {
  const { pivotY } = neck(pitch),
    c = Math.cos(PI / 16),
    w = pivotY * Math.tan(PI / 16)
  function path(skin: number) {
    const out: number[][] = []
    function arc(x: number, z: number, dx: number, dz: number, start = 0) {
      for (let j = start; j <= 64; j++) {
        const a = (PI * j) / 64
        out.push([x + dx * Math.sin(a), z + dz * Math.cos(a)])
      }
    }
    arc(0, 0, -3.5 * pitch - skin, -3.5 * pitch - skin, 32)
    arc(w, 2 * pitch, (1.5 * pitch + skin) / c, 1.5 * pitch + skin)
    arc(0, pitch, -0.5 * pitch - skin, -0.5 * pitch - skin)
    arc(w, 2 * pitch, (0.5 * pitch - skin) / c, -0.5 * pitch + skin)
    out.push([0, 2.5 * pitch - skin])
    return [
      ...out
        .slice(1)
        .reverse()
        .map(([x, z]) => [x, -z]),
      ...out,
    ]
  }
  const boundary = [...path(gauge / 2), ...path(-gauge / 2).reverse()]
  return { w, boundary, pivotY }
}
