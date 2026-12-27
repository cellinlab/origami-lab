import { type Course, advanceRun, commissioning, initial, virtualInput } from './controller.ts'
import { frame, formStart, type Stop } from './cycle.ts'
import { foldedAt } from './preform.ts'
import { strokes, inspect } from './closing.ts'
import type { FormSheet } from './preformSheet.ts'

export const branch = formStart + foldedAt
export function inspectionCourse(sheet: FormSheet): Course {
  const gates = commissioning.gates.filter((g) => g.at <= branch)
  if (gates.at(-1)?.at !== branch) throw Error('missing clamp feedback')
  return {
    gates: [
      ...gates,
      { id: 'B09-Q', at: branch + strokes, signal: '测量纸层、空隙和边距', fault: '花瓣折未合拢' },
    ],
    times: commissioning.times.slice(0, branch).concat(Array(strokes).fill(100)),
    finish: () => inspect(sheet, strokes),
  }
}
// Run all upstream checks on fast-forward. A suppressed signal still stops
// the machine at the original checkpoint and prevents the shortcut.
export function prime(course: Course, fault = '') {
  if (!course.finish) throw Error('inspection only')
  const prior = advanceRun(initial(), 1e6, virtualInput(fault), {
    gates: course.gates.slice(0, -1),
    times: course.times,
  })
  if (prior.phase === 'done') prior.phase = 'moving'
  return prior
}
export function inspectedFrame(t: number): Stop {
  if (t < branch) return frame(t)
  if (t > branch + strokes) throw RangeError('unverified flip')
  const f = t % 1
  return {
    ...frame(branch),
    closing: Math.floor(t) - branch + f * f * (3 - 2 * f),
    action: '四对夹指保持 · 对称收边',
  }
}
