// Optional B09 branch. The B10 shaft stays at Z=120 and never rotates.
// Eight material paths lead into the force-driven probe.
import { Vector3 } from 'three'
import { closureNets, scanColumns } from '../physics/closure.ts'
import first from '../physics/kami.json' with { type: 'json' }
import closure from '../physics/closure.json' with { type: 'json' }
import infeed from '../physics/infeed.json' with { type: 'json' }
import turn from '../physics/turn.json' with { type: 'json' }
import reach from '../physics/reach.json' with { type: 'json' }
import squeeze from '../physics/squeeze.json' with { type: 'json' }
import settle from '../physics/settle.json' with { type: 'json' }
import nest from '../physics/nest.json' with { type: 'json' }
import recover from '../physics/recover.json' with { type: 'json' }
import rollingLoad from './rollingLoad.json' with { type: 'json' }
import draw from './draw.json' with { type: 'json' }
import deflection from './deflection.json' with { type: 'json' }
import { vertices } from './skins.ts'
import { edgeX, type FormSheet } from './preformSheet.ts'
import { closingStop } from './bridge.ts'

export const blocks = Object.entries({
  closure,
  infeed,
  turn,
  reach,
  squeeze,
  settle,
  nest,
  recover,
  deflection,
  rollingLoad,
  draw,
})
export const strokes = recover.count - first.count
export const firstDraw = strokes + deflection.spans + 1,
  lastDraw = firstDraw + draw.spans
export const screenMM = 1
// Each increment references its own guided pose. Never accumulate it
// across stations. The rolling pass must meet both neighbouring actions.
function superpose(nets: Float64Array[], bytes: ArrayBuffer) {
  const n = 115,
    size = (3 * n * (n + 1)) / 2
  const offset = rollingLoad.first - first.count
  if (
    rollingLoad.parent !== recover.hash ||
    rollingLoad.count !== recover.count ||
    offset + rollingLoad.spans !== strokes ||
    bytes.byteLength !== 4 * size * (rollingLoad.spans + 1)
  )
    throw Error('B09 rolling source')
  const delta = new Int32Array(bytes)
  let p = 0
  for (let j = 0; j <= rollingLoad.spans; j++) {
    const q = nets[offset + j]
    for (let i = 0; i < n; i++)
      for (let k = i; k < n; k++)
        for (let d = 0; d < 3; d++) {
          const v = delta[p++] / 2 ** 22
          if (v && (!j || j === rollingLoad.spans || (i === k && d === 0)))
            throw Error('rolling seam')
          q[3 * (i * n + k) + d] += v
          if (i !== k) q[3 * (k * n + i) + d] += d === 0 ? -v : v
        }
  }
}
export function extendForm(base: FormSheet, bytes: ArrayBuffer[], withForce = true) {
  if (base.last !== closingStop(0).k || bytes.length !== blocks.length)
    throw Error('B09 closure input')
  const nets = [base.poles(base.last)]
  let hash = first.hash
  blocks.forEach(([name, report], j) => {
    if (name === 'draw') {
      if (draw.parent !== recover.hash || nets.length !== firstDraw) throw Error('draw input')
      const prev = nets[strokes]
      const next = closureNets({ count: recover.count, poles: () => prev }, bytes[j])
      if (next.length !== draw.spans || draw.count !== recover.count + next.length)
        throw Error('draw count')
      nets.push(prev, ...next)
      return
    }
    if (name === 'rollingLoad') {
      if (withForce) superpose(nets, bytes[j])
      return
    }
    if (hash !== report.parent) throw Error('B09 parent')
    const count = first.count + nets.length - 1
    const next = closureNets({ count, poles: () => nets.at(-1)! }, bytes[j])
    if (next.length !== report.spans || count + next.length !== report.count)
      throw Error('B09 spans')
    nets.push(...next)
    hash = report.hash
  })
  const cached = new Map<number, Float64Array>()
  function skin(k: number, reverse = 0, curl = 0) {
    if (k <= base.last) return base.skin(k, reverse, curl)
    const net = nets[k - base.last]
    if (!net || reverse || curl) throw RangeError('no verified flip after B09 closure')
    if (!cached.has(k)) {
      if (cached.size >= 6) cached.delete(cached.keys().next().value!)
      cached.set(k, vertices(net))
    }
    return cached.get(k)!
  }
  return { ...base, skin }
}
export function inspect(sheet: FormSheet, i: number) {
  if (
    !Number.isFinite(i) ||
    i < 0 ||
    (i > strokes + deflection.spans && i < firstDraw) ||
    i > lastDraw
  )
    throw RangeError('B09 inspection interval')
  const k = sheet.last + i
  const a = sheet.skin(Math.floor(k)),
    b = sheet.skin(Math.ceil(k))
  const u = k % 1
  const rows = scanColumns(
    (j) => new Vector3().fromArray(a, 3 * j).lerp(new Vector3().fromArray(b, 3 * j), u),
    first.count + i,
    i >= firstDraw ? draw.bands : undefined,
  )
  const ready = rows.every(
    (r) =>
      r.hits.map((h) => h.label).join() === '10,11,21,20,30,31,41,40' &&
      r.gaps.length === 3 &&
      r.gaps.every((v) => v >= 0),
  )
  const gap = ready ? Math.max(...rows.map((r) => r.gaps.reduce((x, y) => x + y, 0))) : null
  const offset = Math.abs(edgeX(a) * (1 - u) + edgeX(b) * u)
  return {
    offset,
    gap,
    rows,
    pass:
      (i === strokes || i === lastDraw) && gap !== null && gap <= screenMM && offset <= screenMM,
  }
}
