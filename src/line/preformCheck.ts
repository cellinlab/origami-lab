import curl from './curl.json' with { type: 'json' }
import { tipOnly } from './edgeCup.ts'
import { probeRig, rodHome } from './probe.ts'
import { cupMargin } from './handoff.ts'
import { Vector3 } from 'three'
import { machine, type Part } from './machine.ts'
import { crossing } from './check.ts'
import { d, formStart, formEnd, path } from './cycle.ts'
import { gatherAt, gatherRig, travel, type GatherSpline } from './gather.ts'
import {
  formAt,
  formRig,
  sequence,
  railMin,
  open,
  lastKnot,
  trialKnot,
  liftAt,
  releaseAt,
  exchangeAt,
  heldAt,
  clampAt,
  detachAt,
  gatherAtB,
  foldedAt,
  raisedAt,
  landedAt,
  withdrawAt,
  lockAt,
  splitAt,
  arriveAt,
  unloadAt,
  cradle,
  takeStart,
  takeReady,
  takeLift,
  takeEnd,
  rejoinAt,
  retract,
  surveyZ,
  wingsOut,
  backSeal,
  clearedAt,
  backLift,
  backExchange,
  backReturn,
  backHold,
  followAt,
  edgeSeal,
  edgeHome,
  crestAt,
  edgeClear,
  reseatAt,
  frontStroke,
  station,
  turn,
  peak,
  sideAt,
  type Form,
} from './preform.ts'
import { indices } from './skins.ts'
import { readSite, rims, sectors, type FormSheet } from './preformSheet.ts'
import { sites, datum, type Site } from './preformMap.ts'

function assertApart(a: Part, b: Part, c: Part, e: Part, index: number) {
  if (crossing(a, b, c, e)) throw Error(['B07', index, a.id, b.id].join(' '))
}
export function interlocks(q: Form) {
  if (
    q.cart < 0 ||
    q.cart > d.pitch ||
    q.shoe < 0 ||
    q.shoe > 1 ||
    q.split < 0 ||
    q.split > retract ||
    q.tongue < 0 ||
    q.tongue > 1
  )
    throw Error('B11 limits')
  if (
    q.split &&
    (q.shoe !== 1 ||
      q.tongue !== 1 ||
      q.axis !== station.clear ||
      q.receiver ||
      q.outside !== 1 ||
      q.grip)
  )
    throw Error('B11 uncaptured')
  if (q.cart && (q.split !== retract || q.y !== 0 || q.z !== d.deck + d.park))
    throw Error('B11 blocked')
  if (
    (q.cy || q.cz !== d.deck + d.park) &&
    (q.cart !== d.pitch ||
      (!q.paper && !q.takeHold) ||
      q.cz < surveyZ ||
      q.cy > cradle.toolY ||
      q.cy < -32 ||
      (q.cz < d.deck + d.park && q.cy !== -32))
  )
    throw Error('C probe')
  if (
    q.takeY > 0 ||
    q.takeY < -cradle.stroke ||
    q.takeZ < 0 ||
    q.takeZ > cradle.clearance ||
    (q.takeHold && (q.takeGap || q.takeOut)) ||
    (q.takeZ && (!q.takeHold || q.landed || q.front || q.paper)) ||
    (q.takeOut && q.takeGap !== 1) ||
    (q.takeY !== -cradle.stroke &&
      (q.cy !== cradle.toolY || q.cart !== d.pitch || q.cz !== d.deck + d.park))
  )
    throw Error('C12 axis limits')
  if (q.drop < 0 || q.drop > frontStroke || (q.front && (q.tip || q.drop || !q.landed)))
    throw Error('conflicting vacuum')
  if (
    q.reverseK &&
    (!q.landed ||
      !q.grip ||
      q.drop !== frontStroke ||
      q.rearOut !== 1 ||
      q.rearOpen !== 1 ||
      (!q.tip && !q.rod))
  )
    throw Error('unsupported back pick')
  if (
    q.curlK &&
    (!q.rod ||
      q.tip ||
      q.reverseK !== sequence[backLift].reverseK ||
      q.y !== -95 ||
      q.z !== d.deck + d.park ||
      q.tilt > 60)
  )
    throw Error('unsupported probe stroke')
  if (q.k < 0 || q.k > lastKnot + 126) throw Error('paper span')
  if (q.k > lastKnot && q.k < lastKnot + 126 && !q.grip) throw Error('unclamped fold')
  if (q.paper && !q.lower && !q.grip && !q.landed) throw Error('unsupported sheet')
  if (q.grip && (q.outside || q.spread)) throw Error('open grip')
  if (q.landed && (q.receiver || q.angle !== Math.PI || q.sheetZ !== station.land))
    throw Error('landing mismatch')
  if (q.k > 0 && q.k < open && !(q.sides && q.top && q.prop && !q.tip))
    throw Error('precrease grip')
  if (q.k > open && q.k < trialKnot && !q.tip) throw Error('trial grip')
  if (q.k > trialKnot && q.k < lastKnot && !q.rod) throw Error('unsupported flap')
  const edge = q.curlK >= tipOnly && q.rod && !q.tip && q.grip && q.landed && !q.front
  if (q.curlK > tipOnly && (!q.sides || q.cupAngle > 45 || q.cupAngle < 0))
    throw Error('unsupported edge')
  if (q.k > open && (q.top || q.prop || q.py < 180 || (!edge && (q.sides || q.sy < 90))))
    throw Error('wrong layer')
  if (
    q.sx - 5 < railMin ||
    q.sx + 5 > 58 ||
    q.sy + 4 > 143 ||
    q.sy + 204 < 165 ||
    q.sz + 26 + 10 > 190
  )
    throw Error('side limits')
  if (q.py - 6 > 207 || q.py + 214 < 229 || q.pz > 84) throw Error('prop limit')
}
const active = (q: Form, name: Site) =>
  name !== 'back' &&
  (name === 'lower' ||
    (name === 'prop' ? q.prop : name === 'tip' ? q.tip : name === 'crown' ? q.top : q.sides))
const up = (s: Site) => s !== 'lower' && s !== 'prop'
type Marker = { a: Vector3; b: Vector3; ids: number[] }
function watch(a: Float64Array, b: Float64Array, name: Site) {
  const centered = (v: Float64Array, j: number) => {
    const x = readSite(v, name, j)
    x.z -= datum
    return x
  }
  const points = rims[name].map((weights, j) => ({
    a: centered(a, j),
    b: centered(b, j),
    ids: weights.filter((w) => w.weight > 1e-10).map((w) => w.index),
  }))
  const v = points.flatMap((p) => [p.a, p.b])
  const box = (k: 'x' | 'y' | 'z') => [
    Math.min(...v.map((p) => p[k])),
    Math.max(...v.map((p) => p[k])),
  ]
  return { points, x: box('x'), y: box('y'), z: box('z'), name, side: up(name) ? 1 : -1 }
}
// For a triangle edge relative to the moving marker, the signed XY
// area is quadratic. Test all three Bernstein coefficients. Opposite
// signs on two edges certify that the marker stays outside the triangle.
function edge(
  x: number,
  y: number,
  X: number,
  Y: number,
  u: number,
  v: number,
  U: number,
  V: number,
) {
  const a = x * v - y * u,
    b = (x * V - y * U + X * v - Y * u) / 2,
    c = X * V - Y * U
  return Math.min(a, b, c) > 1e-10 ? 1 : Math.max(a, b, c) < -1e-10 ? -1 : 0
}
export function exposed(
  p: Marker,
  side: number,
  a: Float64Array,
  b: Float64Array,
  i: number,
  j: number,
  k: number,
) {
  const u = 3 * i,
    v = 3 * j,
    w = 3 * k
  const x = a[u] - p.a.x,
    y = a[u + 1] - p.a.y,
    X = b[u] - p.b.x,
    Y = b[u + 1] - p.b.y
  const r = a[v] - p.a.x,
    s = a[v + 1] - p.a.y,
    R = b[v] - p.b.x,
    S = b[v + 1] - p.b.y
  const h = a[w] - p.a.x,
    l = a[w + 1] - p.a.y,
    H = b[w] - p.b.x,
    L = b[w + 1] - p.b.y
  if (
    Math.min(x, r, h, X, R, H) > 1e-10 ||
    Math.max(x, r, h, X, R, H) < -1e-10 ||
    Math.min(y, s, l, Y, S, L) > 1e-10 ||
    Math.max(y, s, l, Y, S, L) < -1e-10
  )
    return true
  if (p.ids.every((m) => m === i || m === j || m === k))
    return edge(r - x, s - y, R - X, S - Y, h - x, l - y, H - X, L - Y) === side
  if (
    Math.max(...[u, v, w].flatMap((m) => [(a[m + 2] - p.a.z) * side, (b[m + 2] - p.b.z) * side])) <
    -1e-10
  )
    return true
  const ab = edge(x, y, X, Y, r, s, R, S),
    bc = edge(r, s, R, S, h, l, H, L),
    ca = edge(h, l, H, L, x, y, X, Y)
  if (Math.min(ab, bc, ca) < 0 && Math.max(ab, bc, ca) > 0) return true
  // The two skins are closer than a typical cell's height variation.
  // Use the cubic signed volume as well as the projected orientation.
  const sign = side * edge(r - x, s - y, R - X, S - Y, h - x, l - y, H - X, L - Y)
  if (!sign) return false
  const va = [
    [x, y, a[u + 2] - p.a.z],
    [X, Y, b[u + 2] - p.b.z],
  ]
  const vb = [
    [r, s, a[v + 2] - p.a.z],
    [R, S, b[v + 2] - p.b.z],
  ]
  const vc = [
    [h, l, a[w + 2] - p.a.z],
    [H, L, b[w + 2] - p.b.z],
  ]
  function det(i: number, j: number, k: number) {
    const [x, y, z] = va[i],
      [r, s, t] = vb[j],
      [h, l, m] = vc[k]
    return sign * (x * (s * m - t * l) - y * (r * m - t * h) + z * (r * l - s * h))
  }
  return (
    Math.max(
      det(0, 0, 0),
      det(1, 1, 1),
      (det(1, 0, 0) + det(0, 1, 0) + det(0, 0, 1)) / 3,
      (det(1, 1, 0) + det(0, 1, 1) + det(1, 0, 1)) / 3,
    ) < -1e-10
  )
}

export function checkTransfer(prev: Form, q: Form, t: number) {
  if (
    t > withdrawAt &&
    t <= unloadAt &&
    (!prev.paper || !q.paper || !q.front || !q.landed || q.drop || q.reverseK || q.grip)
  )
    throw Error('lost transport vacuum')
  if (t >= lockAt && t <= rejoinAt && q.shoe !== 1) throw Error('unlocked cassette')
  if (t >= splitAt && t < rejoinAt && q.split !== retract) throw Error('rear coupling')
  if (t >= arriveAt && t <= takeEnd + 1 && q.cart !== d.pitch) throw Error('wrong dock')
  if (
    prev.paper !== q.paper &&
    (t !== unloadAt + 1 ||
      !prev.takeHold ||
      prev.cy !== cradle.toolY ||
      prev.cz !== d.park + d.deck)
  )
    throw Error('early unloading')
  if (t >= takeStart) {
    if (
      q.takeHold !== t >= unloadAt ||
      q.takeOut !== Number(t < takeReady) ||
      q.takeGap !== Number(t < unloadAt - 1) ||
      q.takeY !== (t === takeStart || t >= takeEnd ? -cradle.stroke : 0) ||
      q.takeZ !== (t >= takeLift ? cradle.clearance : 0) ||
      q.cy !== (t <= takeEnd ? cradle.toolY : 0) ||
      q.paper !== t <= unloadAt ||
      q.front !== q.paper ||
      q.landed !== q.paper
    )
      throw Error('C12 transfer')
    if (t === takeLift && (prev.front || prev.landed || !prev.takeHold))
      throw Error('C12 not vented')
    if (t === takeEnd && (prev.takeZ !== cradle.clearance || !prev.takeHold))
      throw Error('C12 short lift')
    if (t === takeEnd + 2 && prev.takeY !== -cradle.stroke) throw Error('C12 return blocked')
  } else if (
    q.takeHold ||
    q.takeOut !== 1 ||
    q.takeGap !== 1 ||
    q.takeZ ||
    q.takeY !== -cradle.stroke
  )
    throw Error('C12 not parked')
  if (
    q.cart !== prev.cart &&
    [q, prev].some(
      (p) =>
        p.split !== retract ||
        p.shoe !== 1 ||
        p.cy ||
        p.cz !== d.deck + d.park ||
        p.paper !== q.paper,
    )
  )
    throw Error('moving transfer')
  if (t <= liftAt && (q.ballY !== rodHome.ballY || q.ballZ !== rodHome.ballZ || q.rod))
    throw Error('early rod')
  if (t > liftAt && t <= exchangeAt && !q.tip) throw Error('released before support')
  if (t > exchangeAt && t <= heldAt && (!prev.rod || !q.rod)) throw Error('rod lost')
  const back = t > wingsOut && t < withdrawAt
  if (t >= releaseAt && !back && (q.tip || q.z !== d.park + d.deck)) throw Error('upper not clear')
  if (t > liftAt && t <= releaseAt && q.k !== trialKnot) throw Error('handoff motion')
  if (t > heldAt && t <= clampAt && !q.rod) throw Error('unconfirmed handoff')
  if (t > clampAt && t <= landedAt && (!prev.grip || !q.grip)) throw Error('lost side grip')
  if (t > heldAt && q.k !== lastKnot + Math.max(0, Math.min(126, t - gatherAtB)))
    throw Error('flap not retained')
  if (t > detachAt && t <= landedAt && q.sheetZ !== q.axis) throw Error('shaft misaligned')
  if (t > gatherAtB && t <= foldedAt && q.jawK !== q.k - lastKnot) throw Error('jaw tracking')
  if (t <= detachAt && t > 0 && !prev.lower) throw Error('early base release')
  if (t > landedAt && t <= withdrawAt && (!prev.landed || !q.landed)) throw Error('receiver lost')
  if (t > landedAt && t <= withdrawAt) {
    const width = Math.min(t - edgeSeal, edgeHome - t)
    const k =
      t >= crestAt && t <= edgeClear
        ? tipOnly + Math.max(0, width)
        : Math.max(0, Math.min(t - backHold, followAt - t))
    if (q.sides !== width >= 0 || (t > edgeSeal && t <= edgeHome && !prev.sides))
      throw Error('edge vacuum')
    if (t >= edgeSeal - 1 && t <= edgeHome + 1) {
      const [sx, sy, z, x, angle] = curl.edges[k - tipOnly]
      const [y, dz] = curl.knots[k]
      if (
        q.sx !== sx ||
        q.sy !== sy ||
        q.sz !== station.land + z ||
        q.ballY !== y ||
        q.ballZ !== station.land + dz ||
        q.edgeX !== x ||
        q.cupAngle !== angle
      )
        throw Error('edge registration')
    }
    if (
      t >= crestAt &&
      t <= edgeClear &&
      !q.sides &&
      q.sy !== prev.sy &&
      (q.sx !== 51 || q.sz !== 153)
    )
      throw Error('unsafe edge traverse')
    if (
      q.curlK !== k ||
      (k > 0 && (q.tip || !q.rod || !prev.rod || q.y !== -95 || q.z !== d.deck + d.park))
    )
      throw Error('unsafe probe stroke')
    if (t <= reseatAt && (!q.grip || !prev.grip)) throw Error('lost side grip')
    if (t >= wingsOut && (q.rearOpen !== 1 || q.rearOut !== 1)) throw Error('blocked rear jaw')
    if ((t < backSeal - 1 || t >= reseatAt) && !q.front) throw Error('front vacuum lost')
    if (t >= backSeal - 1 && t < reseatAt && q.front) throw Error('residual vacuum')
    if (q.drop !== prev.drop && (!q.tip || !prev.tip || q.reverseK || q.front || prev.front))
      throw Error('unsafe piston stroke')
    if (
      q.reverseK !== prev.reverseK &&
      (!q.tip || !prev.tip || q.rod || prev.rod || Math.abs(q.reverseK - prev.reverseK) !== 1)
    )
      throw Error('unsupported return')
    if (
      (t >= backSeal && t <= backExchange && !q.tip) ||
      (t >= backReturn && t <= reseatAt - 2 && !q.tip)
    )
      throw Error('back vacuum lost')
    if (t >= backExchange && t <= backReturn && !q.rod) throw Error('back probe lost')
    if (
      q.ballY !== rodHome.ballY &&
      (q.drop !== frontStroke || q.reverseK !== sequence[backLift].reverseK)
    )
      throw Error('blocked reverse probe')
    if (t > reseatAt && (!prev.front || q.tip || q.rod || q.reverseK || q.drop))
      throw Error('unsafe release')
  }
  if (
    t > detachAt &&
    (q.lower || (!back && (q.rod || q.ballY !== rodHome.ballY || q.ballZ !== rodHome.ballZ)))
  )
    throw Error('obstruction')
  if (
    q.angle !== prev.angle &&
    (prev.axis !== station.turn ||
      q.axis !== station.turn ||
      q.outside ||
      q.spread ||
      q.receiver !== station.dock ||
      q.y !== -95 ||
      (q.paper && t !== raisedAt + 1))
  )
    throw Error('rotation interlock')
  if (t > releaseAt && t <= heldAt && q.k !== prev.k + 1) throw Error('paper not following')
}
// The upper flexible lip follows material until vented. During
// withdrawal its edge interpolates to a circle on the retracted axis.
function upperRim(q: Form, skin: Float64Array) {
  return Array.from({ length: sectors }, (_, i) => {
    if (q.z !== d.deck + d.park) return readSite(skin, 'tip', i + 1)
    const angle = (2 * Math.PI * i) / sectors
    return new Vector3(4 * Math.cos(angle), q.y + 4 * Math.sin(angle), q.z)
  })
}
function bounds(p: Part, q: Part) {
  const l = (i: number) => Math.min(p.center[i] - p.size[i] / 2, q.center[i] - q.size[i] / 2)
  const h = (i: number) => Math.max(p.center[i] + p.size[i] / 2, q.center[i] + q.size[i] / 2)
  return { id: p.id, x: l(0), X: h(0), y: l(1), Y: h(1), z: l(2) - datum, Z: h(2) - datum }
}
export function validateForm(sheet: FormSheet, spline: GatherSpline, idle: Part[] = []) {
  const fixed = gatherRig(gatherAt(27, spline)),
    parked = formRig(formAt(0)).concat(probeRig(rodHome))
  const faces = indices().all.array
  let pairs = 0,
    cells = 0,
    rays = 0,
    checks = 0
  let minCup = Infinity,
    minBoot = Infinity,
    maxBoot = 0,
    maxBack = 0,
    seatMove = 0,
    maxHeight = 0
  const initial = sheet.skin(0),
    anchor = readSite(initial, 'lower')
  const back = readSite(initial, 'back')
  let floor = Infinity,
    tongue = Infinity,
    liftedDrift = 0
  let drift7 = 0,
    upper = 0,
    lower = 0
  const skins = (q: Form) => sheet.skin(q.k)
  const at = (j: number) =>
    formRig(sequence[j]).concat(probeRig(sequence[j]), machine(path[formStart + j]), fixed)
  let left = at(0)
  for (let step = 1; step < path.length; step++) {
    if (step > formStart && step <= formEnd) continue
    const a = machine(path[step - 1]),
      b = machine(path[step])
    for (const p of parked)
      for (let j = 0; j < a.length; j++) {
        assertApart(p, a[j], p, b[j], step)
        pairs++
      }
  }
  for (const [t, q] of sequence.entries()) {
    interlocks(q)
    if (t === 0) continue
    const prev = sequence[t - 1],
      a = skins(prev),
      b = skins(q),
      right = at(t)
    checkTransfer(prev, q, t)
    // Subsequent strokes move the entire sheet. Check in the rotating frame.
    if (t > detachAt) continue
    if (Math.abs(q.k - prev.k) > 1) throw Error('skipped knot')
    const m = parked.length
    for (let i = 0; i < m; i++)
      for (let j = i + 1; j < left.length; j++) {
        if (t > liftAt && left[i].id === 'handoff-tip' && left[j].id === 'tool1-cup') {
          const g = cupMargin(prev, q, upperRim(prev, a), upperRim(q, b))
          if (!(g > 0)) throw Error('cup vs tip ' + t)
          minCup = Math.min(minCup, g)
        } else assertApart(left[i], left[j], right[i], right[j], t)
        pairs++
      }
    const offset = left.length - fixed.length
    for (let j = m; j < offset; j++)
      for (let i = offset; i < left.length; i++) {
        if (t > liftAt && left[i].id === 'handoff-tip' && left[j].id === 'tool1-cup') {
          const g = cupMargin(prev, q, upperRim(prev, a), upperRim(q, b))
          if (!(g > 0)) throw Error('cup vs tip ' + t)
          minCup = Math.min(minCup, g)
        } else assertApart(left[i], left[j], right[i], right[j], t)
        pairs++
      }
    // All rigid surfaces except the replaceable flexible bellows. Bound
    // every triangle by the hull of its six endpoints, including sidewalls.
    const obstacles = left
      .concat(t <= heldAt ? idle : [])
      .map((p, j) => bounds(p, right[j] ?? p))
      .filter(
        (p) =>
          p.id !== 'tool1-cup' &&
          // Ball and moving shaft are checked against the same decoded
          // mesh in the tool frame by physics/line/sweep.cpp.
          !(t > liftAt && ['handoff-tip', 'handoff-shaft', 'handoff-sleeve'].includes(p.id)) &&
          p.x < 110 &&
          p.X > -110 &&
          p.y < 110 &&
          p.Y > -110 &&
          p.Z > -36 &&
          p.z < 90,
      )
    const sight = (Object.keys(sites) as Site[])
      .filter((s) => active(q, s) || active(prev, s))
      .map((s) => watch(a, b, s))
    rays += sight.length * (sectors + 1)
    for (const r of sight) {
      if (r.name === 'lower' && t <= liftAt)
        seatMove = Math.max(seatMove, anchor.distanceTo(readSite(b, 'lower')))
      for (const p of r.points) {
        const base =
          r.name === 'prop'
            ? q.pz - 3
            : r.name === 'lower'
              ? d.deck + 24.5
              : r.name === 'crown' || r.name === 'tip'
                ? q.z + 8
                : q.sz + 6
        if (active(q, r.name)) {
          const g = r.side * (base - datum - p.b.z)
          minBoot = Math.min(minBoot, g)
          maxBoot = Math.max(maxBoot, g)
          if (g < 1) throw Error(['boot', q.k, r.name, g].join(' '))
        }
      }
    }
    liftedDrift = Math.max(liftedDrift, anchor.distanceTo(readSite(b, 'lower')))
    const motion = readSite(b, 'back').distanceTo(back)
    maxBack = Math.max(maxBack, motion)
    if (t <= sideAt) drift7 = Math.max(drift7, motion)
    if (q.k === peak) {
      upper = readSite(b, 'crown').z - readSite(sheet.skin(turn), 'crown').z
      lower = readSite(b, 'prop').z - readSite(sheet.skin(turn), 'prop').z
    }
    maxHeight = Math.max(maxHeight, readSite(b, 'right').z)
    for (let p = 0; p < faces.length; p += 3) {
      const u = faces[p] * 3,
        v = faces[p + 1] * 3,
        w = faces[p + 2] * 3
      const x = Math.min(a[u], a[v], a[w], b[u], b[v], b[w]),
        X = Math.max(a[u], a[v], a[w], b[u], b[v], b[w])
      const y = Math.min(a[u + 1], a[v + 1], a[w + 1], b[u + 1], b[v + 1], b[w + 1]),
        Y = Math.max(a[u + 1], a[v + 1], a[w + 1], b[u + 1], b[v + 1], b[w + 1])
      const z = Math.min(a[u + 2], a[v + 2], a[w + 2], b[u + 2], b[v + 2], b[w + 2]),
        Z = Math.max(a[u + 2], a[v + 2], a[w + 2], b[u + 2], b[v + 2], b[w + 2])
      if (t >= liftAt) {
        floor = Math.min(floor, z + datum)
        if (x <= 10 && X >= -10 && Y >= travel.lowerY - 14)
          tongue = Math.min(tongue, z + datum - 45 - travel.thickness)
      }
      if (!(x > -110 && X < 110 && y > -110 && Y < 110 && z > -36 && Z < 90))
        throw Error('paper outside broad phase')
      for (const part of obstacles)
        if (x <= part.X && X >= part.x && y <= part.Y && Y >= part.y && z <= part.Z && Z >= part.z)
          throw Error(['swept body', t, part.id, p / 3, x, y, z, Z].join(' '))
      cells++
      for (const r of sight) {
        if (
          x > r.x[1] + 1e-8 ||
          X < r.x[0] - 1e-8 ||
          y > r.y[1] + 1e-8 ||
          Y < r.y[0] - 1e-8 ||
          (r.side === 1 ? Z < r.z[0] - 1e-8 : z > r.z[1] + 1e-8)
        )
          continue
        for (const [j, point] of r.points.entries()) {
          checks++
          if (!exposed(point, r.side, a, b, u / 3, v / 3, w / 3))
            throw Error(
              ['blocked', t, q.k, r.name, j, u / 3, v / 3, w / 3, point.ids.join(',')].join(' '),
            )
        }
      }
    }
    left = right
  }
  return {
    parts: parked.length,
    intervals: detachAt,
    pairs,
    cells,
    rays,
    checks,
    floor,
    tongue,
    liftedDrift,
    minCup,
    minBoot,
    maxBoot,
    maxHeight,
    maxBack,
    drift7,
    upper,
    lower,
    seatMove,
  }
}

// Conservative cantilever screen. Take the load at the leading edge,
// with the entire unsupported length carrying its own weight.
export function propLoad(E = 200000, density = 7.85e-6, load = 0.1) {
  if (!(E > 0 && density > 0 && load >= 0)) throw Error('prop load')
  const span = 207 - Math.min(...sequence.map((q) => q.py - 6)),
    I = (12 * 4 ** 3) / 12
  const w = 12 * 4 * density * 9.81
  const sag = (load * span ** 3) / (3 * E * I) + (w * span ** 4) / (8 * E * I)
  const clearance = Math.min(...sequence.map((q) => q.pz - 7)) - (49 + travel.thickness)
  return { span, E, density, load, sag, clearance, margin: clearance - sag }
}
