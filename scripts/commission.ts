// Generate two engineering review sheets from the exact browser program.
// No machine I/O. Times in the trace belong only to the virtual preview.
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { path, last } from '../src/line/cycle.ts'
import {
  initial,
  advanceRun,
  virtualInput,
  requests,
  currentRequest,
  logCSV,
} from '../src/line/controller.ts'
const dir = '.work/commission'
mkdirSync(dir, { recursive: true })
const cycle = advanceRun(initial(), 1e6, virtualInput())
assert.equal(cycle.phase, 'done')
assert.equal(cycle.pos, last)
const tests = ['suppressed_input,expected_stop,actual_stop,missing_feedback,blocked_action']
for (const [i, g] of requests.entries()) {
  const run = advanceRun(initial(), 1e6, virtualInput(g.id))
  assert.equal(run.phase, 'tripped')
  assert.equal(currentRequest(run), g)
  assert.equal(run.pos, g.at)
  assert.equal(run.log.length, i + 1)
  const next = requests[i + 1]
  const blocked = next?.at === g.at ? next.signal : (path[g.at + 1]?.action ?? '确认循环结束')
  tests.push([g.id, g.at, run.pos, g.fault, blocked].join(','))
}
writeFileSync(dir + '/cycle.csv', logCSV(cycle))
writeFileSync(dir + '/missing-input.csv', tests.join('\r\n') + '\r\n')
console.log(
  last,
  'spans,',
  cycle.log.length,
  'virtual acknowledgements,',
  tests.length - 1,
  'individual stops verified in',
  dir,
)
