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
})
export const strokes = recover.count - first.count
export const screenMM = 1
export function extendForm(base: FormSheet, bytes: ArrayBuffer[]) {
  if (base.last !== closingStop(0).k || bytes.length !== blocks.length)
    throw Error('B09 closure input')
  const nets = [base.poles(base.last)]
  let hash = first.hash
  blocks.forEach(([, report], j) => {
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
  if (!Number.isFinite(i) || i < 0 || i > strokes + deflection.spans)
    throw RangeError('B09 inspection interval')
  const k = sheet.last + i
  const a = sheet.skin(Math.floor(k)),
    b = sheet.skin(Math.ceil(k))
  const u = k % 1
  const rows = scanColumns(
    (j) => new Vector3().fromArray(a, 3 * j).lerp(new Vector3().fromArray(b, 3 * j), u),
    first.count + i,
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
    pass: i === strokes && gap !== null && gap <= screenMM && offset <= screenMM,
  }
}
