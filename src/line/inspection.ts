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
import { drawGates, drawEnd, drawFrame } from './draw.ts'
import { strokes, inspect, lastDraw } from './closing.ts'
import type { FormSheet } from './preformSheet.ts'

export const branch = formStart + foldedAt
export function inspectionCourse(sheet: FormSheet, limit = 3, draw = false): Course {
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
      {
        id: 'B09-Q',
        at: branch + clear + (draw ? drawEnd : 0) + 1,
        signal: '测量纸层、空隙和边距',
        fault: '花瓣折未合拢',
      },
    ],
    times: commissioning.times.slice(0, branch).concat(
      Array.from({ length: clear }, (_, i) => nipDuration(i + 1)),
      ...(draw ? [3700, 3700, 2450, 2100, ...Array(drawEnd - 4).fill(950)] : []),
      200,
    ),
    finish: () => inspect(sheet, draw ? lastDraw : strokes),
  }
}
// Run all upstream checks on fast-forward. A suppressed signal still stops
// the machine at the original checkpoint and prevents the shortcut.
export function prime(
  course: Course,
  fault = '',
  target: 'draw' | 'edge' | 'press' | 'roll' | 'loaded' | 'clamped' | 'peak' = 'edge',
) {
  if (!course.finish) throw Error('inspection only')
  const prior = advanceRun(initial(), 1e6, virtualInput(fault, course), {
    gates: course.gates.filter(
      (g) =>
        g.at <=
        (course.prefix ?? 0) +
          branch +
          (target === 'draw'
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
export function inspectedFrame(t: number, draw = false): Stop {
  if (t < branch) return frame(t)
  if (t > branch + clear + (draw ? drawEnd : 0) + 1) throw RangeError('unverified flip')
  const f = t % 1
  const u = Math.floor(t) - branch + f * f * (3 - 2 * f)
  if (draw && t >= branch + clear)
    return { ...frame(branch), ...nipFrame(clear), ...drawFrame(Math.min(drawEnd, u - clear)) }
  return {
    ...frame(branch),
    ...nipFrame(Math.min(clear, u)),
  }
}
