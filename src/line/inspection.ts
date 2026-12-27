import { braceAt, braceStep, braceEnd, seated } from './brace.ts'
import { requiredGrip } from './braceLoad.ts'
import { type Course, advanceRun, commissioning, initial, virtualInput } from './controller.ts'
import {
  nipFrame,
  clear,
  gates as pressGates,
  nipDuration,
  dock,
  pressed,
  peak,
  released,
  probeAt,
  touch,
  rollAt,
} from './nip.ts'
import { frame, formStart, type Stop } from './cycle.ts'
import { foldedAt } from './preform.ts'
import { drawGates, drawEnd, drawFrame, sideGates, sideEnd, sideFrame } from './draw.ts'
import { strokes, inspect, lastDraw, lastSide } from './closing.ts'
import type { FormSheet } from './preformSheet.ts'

export const branch = formStart + foldedAt
type Draw = boolean | 'alternate' | 'brace'
const alternating = (draw: Draw) => draw === 'alternate' || draw === 'brace'
const duration = (draw: Draw) =>
  draw === 'brace'
    ? sideEnd + 2 + braceEnd
    : draw === 'alternate'
      ? sideEnd + 2
      : draw
        ? drawEnd
        : 0
export function inspectionCourse(
  sheet: FormSheet,
  limit = 3,
  draw: Draw = false,
  gripMu = 0.3,
): Course {
  if (!(gripMu >= 0 && Number.isFinite(gripMu))) throw RangeError('brace friction')
  const braced = draw === 'brace'
  function support(from: number) {
    if (!braced) return []
    return Array.from({ length: seated }, (_, j) => {
      const i = from + j + 1
      const { signal, fault } = braceStep(i)
      return {
        at: branch + clear + (from ? sideEnd + 2 : drawEnd) + i,
        id: 'H-' + i,
        signal,
        fault,
        ...(i === seated ? { support: { mu: gripMu, required: requiredGrip } } : {}),
      }
    })
  }
  if (!(limit > 0 && limit <= 3)) throw RangeError('invalid incremental force limit')
  const maxLoad = Math.max(
    ...Array.from({ length: pressed - touch + 1 }, (_, i) => {
      const r = rollAt(touch + i)
      return Math.max(r.lowerForce, r.upperForce)
    }),
  )
  const gates = commissioning.gates.filter((g) => g.at <= branch)
  if (gates.at(-1)?.at !== branch) throw Error('missing clamp feedback')
  return {
    gates: [
      ...gates,
      ...pressGates.map(([i, signal, fault]) => ({
        id: 'P-' + i,
        at: branch + i,
        signal,
        fault,
        rollingLimit: i === dock ? { peak: maxLoad, limit } : undefined,
        roll: i >= touch && i <= pressed ? rollAt(i) : undefined,
        probe:
          i >= pressed && i <= released
            ? {
                ...probeAt(i),
                next: i < peak ? Math.max(probeAt(i + 1).upper, probeAt(i + 1).lower) : 0,
                limit,
              }
            : undefined,
      })),
      ...(draw
        ? drawGates.map(([i, signal, fault]) => ({
            at: branch + clear + i,
            id: 'D-' + i,
            signal,
            fault,
          }))
        : []),
      ...support(0),
      ...(alternating(draw)
        ? sideGates.map(([i, signal, fault]) => ({
            at: branch + clear + i + (braced ? seated : 0),
            id: 'S-' + (i - drawEnd),
            signal,
            fault,
          }))
        : []),
      ...support(seated),
      {
        id: 'B09-Q',
        at: branch + clear + duration(draw) + 1,
        signal: '测量纸层、空隙和边距',
        fault: '花瓣折未合拢',
      },
    ],
    times: commissioning.times.slice(0, branch).concat(
      Array.from({ length: clear }, (_, i) => nipDuration(i + 1)),
      ...(draw ? [3700, 3700, 2450, 2100, ...Array(drawEnd - 4).fill(950)] : []),
      ...(braced ? Array.from({ length: seated }, (_, j) => braceStep(j + 1).ms) : []),
      ...(alternating(draw) ? Array(sideEnd + 2 - drawEnd).fill(950) : []),
      ...(braced ? Array.from({ length: seated }, (_, j) => braceStep(seated + j + 1).ms) : []),
      200,
    ),
    finish: () => inspect(sheet, alternating(draw) ? lastSide : draw ? lastDraw : strokes),
  }
}
// Run all upstream checks on fast-forward. A suppressed signal still stops
// the machine at the original checkpoint and prevents the shortcut.
export function prime(
  course: Course,
  fault = '',
  target: 'alternate' | 'draw' | 'edge' | 'press' | 'roll' | 'loaded' | 'clamped' | 'peak' = 'edge',
) {
  if (!course.finish) throw Error('inspection only')
  const prior = advanceRun(initial(), 1e6, virtualInput(fault, course), {
    gates: course.gates.filter(
      (g) =>
        g.at <=
        (course.prefix ?? 0) +
          branch +
          (target === 'alternate'
            ? clear + drawEnd
            : target === 'draw'
              ? clear
              : target === 'peak'
                ? peak
                : target === 'loaded'
                  ? touch + 145
                  : target === 'roll'
                    ? touch
                    : target === 'clamped'
                      ? pressed
                      : target === 'press'
                        ? dock
                        : 0),
    ),
    times: course.times,
  })
  if (prior.phase === 'done') prior.phase = 'moving'
  return prior
}
export function inspectedFrame(t: number, draw: Draw = false): Stop {
  if (t < branch) return frame(t)
  if (t > branch + clear + duration(draw) + 1) throw RangeError('unverified flip')
  const f = t % 1
  const u = Math.floor(t) - branch + f * f * (3 - 2 * f)
  if (draw === 'brace' && t >= branch + clear + drawEnd) {
    const a = Math.min(duration(draw), u - clear)
    const step = Math.min(seated, a - drawEnd) + Math.max(0, a - sideEnd - 2 - seated)
    const move = sideFrame(Math.max(drawEnd, Math.min(a - seated, sideEnd + 2)))
    return {
      ...frame(branch),
      ...nipFrame(clear),
      ...move,
      braceStroke: step,
      action: step === seated && a > drawEnd + seated ? move.action : braceAt(step).signal,
    }
  }
  if (draw === 'alternate' && t >= branch + clear + drawEnd)
    return {
      ...frame(branch),
      ...nipFrame(clear),
      ...sideFrame(Math.min(duration(draw), u - clear)),
    }
  if (draw && t >= branch + clear)
    return { ...frame(branch), ...nipFrame(clear), ...drawFrame(Math.min(drawEnd, u - clear)) }
  return {
    ...frame(branch),
    ...nipFrame(Math.min(clear, u)),
  }
}
