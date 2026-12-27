import { bill, mm, billSlope, K } from '../models/crane/pattern.ts'
import { screen } from './prefold.ts'
import { R, pitch } from './rollProfile.ts'
import {
  half,
  inner,
  radius,
  reach,
  origins,
  sectionExtent,
  pleat,
  last,
  start,
  end,
  rollStart,
  intercept,
} from './pleat.ts'
import { guide, compact } from './guide.ts'
export const beak = bill * mm
export const sample = 57.07
export const level = 10.72
export const gate = radius + level - reach
export const billHeight = 2,
  billStation = stationAt(billHeight),
  lineEnd = beak / (1 / K + billSlope)
export function stationAt(height: number) {
  return beak - billSlope * height
}
const { PI, atan2, abs, min, max } = Math
export function numberAt(x: number, y: number) {
  return min(8, max(1, 5 + Math.floor((atan2(y, x) * 16) / PI)))
}
// For the final packet u = -height. Intersect the actual centreline,
// including the regions where the old bend overlaps a return.
export function layers(x: number, h: number) {
  const e = sectionExtent(x),
    p = pleat(last)
  // Split at each extremum of H. A horizontal ray cannot miss a
  // short branch between sample sites. Treat exact tangencies once.
  const knots = [
    0,
    (start + end) / 2,
    rollStart + (Math.PI * R) / 2 + 0.4 / 2,
    intercept - end + (PI * inner) / 2,
  ]
  const stops = [...knots.filter((y) => y < e), e]
  const hits: { v: number; y: number; sector: number }[] = []
  const add = (y: number) => {
    for (const dir of [-1, 1]) {
      hits.push({ v: p.at(dir * y).v, y: dir * y, sector: numberAt(x, dir * y) })
    }
  }
  for (let i = 1; i < stops.length; i++) {
    let l = stops[i - 1],
      r = stops[i]
    const a = p.at(l).u + h,
      b = p.at(r).u + h
    if (Math.abs(b) < 1e-11) add(r)
    if (Math.abs(a) < 1e-11 || Math.abs(b) < 1e-11 || a * b >= 0) continue
    for (let j = 0; j < 45; j++) {
      const t = (l + r) / 2
      if (a * (p.at(t).u + h) > 0) l = t
      else r = t
    }
    add((l + r) / 2)
  }
  return hits.sort((a, b) => a.v - b.v)
}
export function edgeOffset(k: number, side = 1, r = 40) {
  const p = guide(k)
  const { u } = p.at(r / Math.SQRT2, (side * r) / Math.SQRT2)
  return abs(u - p.at(20, 0).u)
}
export function stackRoom() {
  const folded = origins(level)
  const left = max(...folded.map((y, i) => y / Math.tan(((i + 1) * PI) / 16)))
  return { left, right: 2 * mm - folded[3], positions: folded }
}
export function feedProbes(k: number) {
  const progress = min(1, max(0, (k - compact) / 56))
  const theta = PI * progress
  const slip = pitch * theta,
    w = inner * PI + slip
  return { slip, locked: (theta * (pitch + half)) / w, free: (progress * half) / inner }
}

// A transverse cross section joining three correctly ordered flat
// plies on one side must rotate through at least pi/2 + pi + pi.
export function parallelLimit(gauge = 2 * half) {
  if (!(gauge > 0)) throw RangeError('paper thickness')
  const width = (2.5 * PI * gauge) / (2 * screen)
  const distance = width / Math.tan((3 * PI) / 16)
  const maxGauge = (beak * gauge) / distance
  return { distance, width, maxGauge }
}
