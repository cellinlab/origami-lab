import type { rollAt } from './nip.ts'
import seal from './sideSeal.json' with { type: 'json' }
import { boot } from './sideSeal.ts'
import data from './preform.json' with { type: 'json' }
// Offline sequencer. Preview time is a dimensionless playback clock scaled
// in ms. No pin numbers, actuator timing or motion commands are generated.
import { path, last, previewDelta, formStart, gatherStart, d, type Stop } from './cycle.ts'
import { sequence, unloadAt, takeEnd } from './preform.ts'
import { program } from './leaf.ts'
import { gatherTimeline } from './gather.ts'

export const unload = formStart + unloadAt
export const clearance = formStart + takeEnd
const routeCheck: Record<number, [string, string]> = {
  0: ['单张与四角定位', '双张或偏斜'],
  1: ['压痕路径复核', '折线偏移'],
  3: ['空载吸头到位', '空载试提不到位'],
  4: ['导指退回', '导指未退清'],
  5: ['颈尾探杆退回', '探杆未退清'],
  6: ['喙部推杆退回', '喙部推杆未退清'],
  7: ['托盘清空', '回程区未清空'],
}
function check(q: Stop): [string, string] {
  if (q.form !== undefined) return [q.action, sequence[q.form].gate]
  if (q.leaf !== undefined) return [q.action, program[q.leaf].gate]
  if (q.gather !== undefined) return [q.action, gatherTimeline[q.gather][1]]
  return routeCheck[q.op]
}
export type Request = {
  id: string
  at: number
  signal: string
  fault: string
  support?: { mu: number; required: number }
  caliper?: { um: number; min: number; max: number }
  lip?: { min: number; max: number; travel: number }
  roll?: ReturnType<typeof rollAt>
  rollingLimit?: { peak: number; limit: number }
  probe?: { um: number; upper: number; lower: number; next: number; limit: number }
}
export const precheck = formStart + 4
function compile() {
  const list: Request[] = []
  function add(at: number, signal: string, fault: string) {
    if (!fault || !signal) throw Error('missing virtual input at ' + at)
    // The A04 shuttle arrives at B before its program changes to B07.
    const bay = 1 + path[at].tray / d.pitch
    if (!Number.isInteger(bay) || bay < 0 || bay > 2) throw Error('gate between stations')
    list.push({
      at,
      ...(at === precheck ? { lip: { min: seal.min, max: seal.max, travel: boot.travel } } : {}),
      signal,
      fault,
      id: 'ABC'[bay] + '-' + at + '-' + (list.at(-1)?.at === at ? 2 : 1),
    })
  }
  path.forEach((q, at) => {
    // Verify the front row BEFORE rear vacuum is lost. The next pose
    // already commands release, so its feedback would arrive too late.
    if (at === gatherStart + 12) add(at - 1, '前排独立承载', '前排承载不足')
    else if (q.gate) add(at, ...check(q))
  })
  add(last, '空托盘回到 A 站', '托盘未归位')
  return list
}
if (seal.hash !== data.hash || seal.depth !== boot.depth) throw Error('stale B07 lip data')
export const requests = compile()
export const scanMs = 20,
  timeoutMs = 1000
const duration = path.map((_, i) => (i === last ? 0 : 1 / previewDelta(i, 1)))
export type Course = {
  batch?: number
  prefix?: number
  gates: Request[]
  times: number[]
  finish?: () => { pass: boolean; offset: number; gap: number | null }
}
export const commissioning: Course = { gates: requests, times: duration }
export function setLipTravel(course: Course, travel: number): Course {
  if (!Number.isFinite(travel) || travel <= 0 || travel > boot.shoulder)
    throw RangeError('lip travel')
  return {
    ...course,
    gates: course.gates.map((g) => (g.lip ? { ...g, lip: { ...g.lip, travel } } : g)),
  }
}
export type Entry = Request & {
  result: 'ack' | 'timeout' | 'reject'
  ms: number
  offset?: number
  gap?: number | null
}
export type Run = {
  pos: number
  elapsed: number
  phase: 'moving' | 'waiting' | 'tripped' | 'done'
  wait: number
  stable: number
  clock: number
  log: Entry[]
}
export function initial(): Run {
  return { pos: 0, elapsed: 0, phase: 'moving', wait: 0, stable: 0, clock: 0, log: [] }
}
export type Read = (gate: Request, age: number) => { id: string; ok: boolean } | undefined
export function virtualInput(missing?: string, course: Course = commissioning): Read {
  if (missing && !course.gates.some((g) => g.id === missing && g.id !== 'B09-Q'))
    throw RangeError('unknown simulated input')
  return (g, age) => ({
    id: g.id,
    ok: g.id !== missing && age >= (g.fault === '取件未确认' ? 600 : 100),
  })
}
// Scan the feedback at fixed boundaries, even if a single render frame
// advances past multiple moves. No read is carried across a handoff.
export function advanceRun(
  state: Run,
  ms: number,
  read: Read,
  course: Course = commissioning,
): Run {
  if (!Number.isFinite(ms) || ms < 0) throw RangeError('invalid preview time')
  const s = { ...state }
  const { gates, times, finish } = course
  const end = gates.at(-1)!.at
  while (ms > 0 && (s.phase === 'moving' || s.phase === 'waiting')) {
    const gate = gates[s.log.length]
    if (s.phase === 'moving') {
      const i = Math.floor(s.pos)
      const left = times[i] - s.elapsed
      const dt = Math.min(ms, left)
      s.clock += dt
      ms -= dt
      if (dt < left) {
        s.elapsed += dt
        s.pos = i + Math.min(1 - 1e-12, s.elapsed / times[i])
        break
      }
      s.pos = i + 1
      s.elapsed = 0
      if (s.pos === end && finish) {
        // A geometry decision is local and cannot be overridden by a virtual input.
        const { pass, offset, gap } = finish()
        s.log = [...s.log, { ...gate, result: pass ? 'ack' : 'reject', ms: 0, offset, gap }]
        s.phase = pass ? 'done' : 'tripped'
      } else if (s.pos === gate.at) s.phase = 'waiting'
      continue
    }
    const dt = Math.min(ms, scanMs - s.elapsed)
    s.elapsed += dt
    s.clock += dt
    ms -= dt
    if (s.elapsed < scanMs) break
    s.elapsed = 0
    s.wait += scanMs
    const input = read(gate, s.wait)
    s.stable = input?.id === gate.id && input.ok === true ? s.stable + 1 : 0
    const ok = s.stable >= 3
    if (!ok && s.wait < timeoutMs) continue
    s.log = [...s.log, { ...gate, result: ok ? 'ack' : 'timeout', ms: s.wait }]
    // Check the predicted load of the *next* advance before enabling it.
    // A positive simulated acknowledgement cannot override this guard.
    if (
      ok &&
      gate.caliper &&
      !(gate.caliper.um >= gate.caliper.min && gate.caliper.um <= gate.caliper.max)
    ) {
      s.log[s.log.length - 1] = { ...s.log.at(-1)!, result: 'reject', fault: '超出单张厚度范围' }
      s.phase = 'tripped'
    } else if (ok && gate.support && !(gate.support.mu >= gate.support.required)) {
      s.log[s.log.length - 1] = {
        ...s.log.at(-1)!,
        result: 'reject',
        fault: gate.id === 'H-6' ? '中线夹防滑余量不足' : '接料摩擦余量不足',
      }
      s.phase = 'tripped'
    } else if (ok && gate.lip && (!(gate.lip.min > 0) || !(gate.lip.max <= gate.lip.travel))) {
      s.log[s.log.length - 1] = { ...s.log.at(-1)!, result: 'reject', fault: '侧吸唇行程不足' }
      s.phase = 'tripped'
    } else if (ok && gate.rollingLimit && gate.rollingLimit.peak > gate.rollingLimit.limit) {
      s.log[s.log.length - 1] = { ...s.log.at(-1)!, result: 'reject', fault: '滚压增力超限' }
      s.phase = 'tripped'
    } else if (ok && gate.probe && gate.probe.next > gate.probe.limit) {
      s.log[s.log.length - 1] = { ...s.log.at(-1)!, result: 'reject', fault: '下一档将超过限力' }
      s.phase = 'tripped'
    } else if (!ok) s.phase = 'tripped'
    else {
      s.wait = s.stable = 0
      s.phase = s.pos === end ? 'done' : gates[s.log.length].at === s.pos ? 'waiting' : 'moving'
    }
  }
  return s
}
// Replay the actual upstream gates, stopping at the last one before the
// selected lip pose. No shortcut can override a timeout or local reject.
export function atLip(course: Course, missing = '', k = seal.high) {
  if (!Number.isInteger(k) || k < 0 || k > data.peak) throw RangeError('lip pose')
  const target = (course.prefix ?? 0) + formStart + 6 + k
  const gates = course.gates.filter((g) => g.at <= target)
  const run = advanceRun(initial(), 1e6, virtualInput(missing, course), {
    times: course.times,
    gates,
  })
  if (run.phase !== 'done') return run
  run.phase = 'moving'
  const dt = course.times.slice(run.pos, target).reduce((sum, t) => sum + t, 0)
  return advanceRun(run, dt, virtualInput(missing, course), course)
}
export function currentRequest(s: Run, { gates }: Course = commissioning) {
  return s.phase === 'tripped' ? gates[s.log.length - 1] : gates[s.log.length]
}
export function stock(pos: number, occupied = false) {
  if (pos <= unload) return 'sheet'
  if (pos === clearance && occupied) return 'unknown'
  if (pos < clearance) return 'gripped'
  return 'empty'
}
export function logCSV(run: Run, course: Course = commissioning) {
  if (course.batch) {
    const stride = course.batch
    return (
      [
        'sheet,virtual_input,node,local_node,check,missing_feedback,result,preview_wait_ms,sample_um,support_mu,required_mu',
        ...run.log.map((e) =>
          [
            e.id.split('/')[0],
            e.id,
            e.at,
            ((e.at - 1) % stride) + 1,
            e.signal,
            e.fault,
            e.result,
            e.ms,
            e.result === 'timeout' ? undefined : e.caliper?.um,
            e.support?.mu,
            e.support?.required,
          ].join(','),
        ),
      ].join('\r\n') + '\r\n'
    )
  }
  const discharge = course.gates.some((g) => g.support)

  return (
    [
      'virtual_input,node,stock,check,missing_feedback,result,preview_wait_ms' +
        (course.finish
          ? ',edge_mm,air_mm,upper_travel_um,upper_delta_mN,lower_delta_mN,next_delta_mN,limit_mN,feed_mm,rolling_air_mm,lower_rad,upper_rad,lower_slip_mm,upper_slip_mm,roll_upper_mN,roll_lower_mN,roll_reduction_um,roll_peak_mN,roll_limit_mN'
          : '') +
        ',lip_min_mm,lip_max_mm,lip_travel_mm' +
        (course.prefix ? ',sample_um,min_um,max_um' : '') +
        (discharge ? ',support_mu,required_mu' : ''),
      ...run.log.map((e) =>
        [
          e.id,
          e.at,
          course.prefix && e.at <= course.prefix
            ? e.result === 'timeout'
              ? 'unknown'
              : e.at < 5
                ? 'magazine'
                : e.at < 13
                  ? 'cup'
                  : 'sheet'
            : e.id.startsWith('O-')
              ? Number(e.id.slice(2)) <= 5
                ? 'gripped'
                : 'nest'
              : course.finish
                ? 'sheet'
                : stock(e.at - (course.prefix ?? 0), e.result === 'timeout'),
          e.signal,
          e.fault,
          e.result,
          e.ms,
          ...(course.finish
            ? [
                e.offset,
                e.gap,
                e.probe?.um,
                e.probe?.upper,
                e.probe?.lower,
                e.probe?.next,
                e.probe?.limit,
                e.roll?.feed,
                e.roll?.air,
                e.roll?.lower,
                e.roll?.upper,
                e.roll?.lowerSlip,
                e.roll?.upperSlip,
                e.roll?.upperForce,
                e.roll?.lowerForce,
                e.roll?.reduction,
                e.rollingLimit?.peak,
                e.rollingLimit?.limit,
              ]
            : []),
          e.lip?.min,
          e.lip?.max,
          e.lip?.travel,
          ...(course.prefix
            ? [e.result === 'timeout' ? undefined : e.caliper?.um, e.caliper?.min, e.caliper?.max]
            : []),
          ...(discharge ? [e.support?.mu, e.support?.required] : []),
        ].join(','),
      ),
    ].join('\r\n') + '\r\n'
  )
}
// Run the same inputs up to a station boundary. A timeout, a failed local
// check or a double pick always wins over the requested preview position.
export function toStation(course: Course, target: number, missing = '') {
  if (!Number.isInteger(target) || target < 1 || target >= course.gates.at(-1)!.at)
    throw RangeError('preview station')
  const gates = course.gates.filter((g) => g.at <= target)
  const read = virtualInput(missing, course)
  if (!gates.length) throw RangeError('station before first check')
  let run = advanceRun(initial(), 1e6, read, { gates, times: course.times })
  if (run.phase !== 'done') return run
  run.phase = 'moving'
  for (let i = run.pos; i < target; i++) {
    run = advanceRun(run, course.times[i], read, course)
    if (run.phase !== 'moving') break
  }
  return run
}
