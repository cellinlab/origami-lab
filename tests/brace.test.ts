import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Triangle, Vector3 } from 'three'
import { closingFiles } from '../scripts/closing.ts'
import { extendForm, lastDraw } from '../src/line/closing.ts'
import { unpackForm } from '../src/line/preformSheet.ts'
import { indices } from '../src/line/skins.ts'
import { braceAt, cage, braceEnd, seated, pinch } from '../src/line/brace.ts'
import { gripLoad, requiredGrip } from '../src/line/braceLoad.ts'
import { nipAt, nipRig, clear } from '../src/line/nip.ts'
import { drawEnd, sideEnd } from '../src/line/draw.ts'
import { inspectionCourse, inspectedFrame, prime, branch } from '../src/line/inspection.ts'
import { withFeeder, feedEnd } from '../src/line/feeder.ts'
import { advanceRun, initial, virtualInput, logCSV } from '../src/line/controller.ts'
const base = unpackForm(
  Uint8Array.from(gunzipSync(readFileSync('public/physics/preform.bin'))).buffer,
)
const sheet = extendForm(base, closingFiles())
const plan = withFeeder(inspectionCourse(sheet, 3, 'brace'))
const pose = (t: number) => inspectedFrame(t - feedEnd, 'brace')
const start = branch + feedEnd + clear + drawEnd
test('Sleeves retain both sliders. The long posts clash even while stowed', () => {
  let gap = Infinity
  for (let t = 0; t <= clear; t++) {
    const { lo, hi } = nipAt(t)
    gap = Math.min(gap, hi - lo - 2 * pinch.radius)
    const { parts } = cage(t)
    const g = parts[7].center[2] - parts[3].center[2] - 2 * pinch.radius
    assert.ok(g > 3.9)
  }
  assert.ok(Math.abs(gap - 2 * (11 - 7.5) + 0.089502) < 1e-7)
  assert.deepEqual(cage(clear, braceEnd), cage())
  assert.deepEqual(cage(clear).frame, nipRig(clear))
  for (let i = 0; i < seated; i += 0.25) {
    assert.deepEqual(cage(clear, i), cage(clear, braceEnd - i))
    const { parts } = cage(clear, i)
    assert.ok(parts[7].center[2] - parts[3].center[2] > 3)
    assert.ok(parts[1].size[1] < 105)
    assert.ok(parts[1].size[1] > 0)
  }
  assert.throws(() => braceAt(12.1), RangeError)
})
test('Both soft balls reach opposite skins of one stationary material patch', () => {
  const idx = indices().all.array
  const patch = [[], []] as number[][]
  for (let i = 0; i < idx.length; i += 3) {
    const k = idx[i] % 50625
    if (Math.abs((k % 225) - 203) <= 2 && Math.abs(Math.floor(k / 225) - 203) <= 2)
      patch[Math.floor(idx[i] / 50625)].push(i)
  }
  const reference = sheet.skin(sheet.last + lastDraw)
  for (let k = 0; k <= sideEnd - drawEnd; k++) {
    const skin = sheet.skin(sheet.last + lastDraw + k)
    for (const [i, sign] of [-1, 1].entries()) {
      const mark = (i * 50625 + 203 * 226) * 3
      assert.deepEqual(skin.slice(mark, mark + 3), reference.slice(mark, mark + 3))
      const r = braceAt(seated)
      const ball = new Vector3(0, r.tipY, (sign < 0 ? r.lower : r.upper) - 120)
      const point = (j: number) => new Vector3().fromArray(skin, 3 * idx[j])
      let distance = Infinity
      for (const f of patch[i]) {
        const triangle = new Triangle(point(f), point(f + 1), point(f + 2))
        distance = Math.min(
          distance,
          triangle.closestPointToPoint(ball, new Vector3()).distanceTo(ball),
        )
      }
      assert.ok(Math.abs(pinch.radius - distance - pinch.preload) < 1e-6)
    }
  }
})
test('A positive command cannot override the least favourable friction cone', () => {
  assert.ok(requiredGrip > 0.06 && requiredGrip < 0.07)
  for (let i = 1; i <= 64; i++) {
    const b = gripLoad(i)
    assert.ok(b.held > 0 && b.held < b.free && b.seamHeld > b.held)
    assert.ok(Math.abs(b.bottom + b.top - 20) < 1e-6)
    assert.ok(b.shear <= 2 * requiredGrip * Math.min(b.bottom, b.top) + 1e-6)
  }
  const slippery = withFeeder(inspectionCourse(sheet, 3, 'brace', 0.04))
  const result = advanceRun(initial(), 1e6, virtualInput('', slippery), slippery)
  assert.equal(result.pos, start + seated)
  assert.equal(result.log.at(-1)?.id, 'H-6')
  assert.equal(result.log.at(-1)?.result, 'reject')
  assert.equal(pose(result.pos).drawStroke, drawEnd)
  assert.match(logCSV(result, slippery), /中线夹防滑余量不足/)
})
test('Support precedes both strokes. Each missed confirmation holds position. Release does not enable turnover', () => {
  const entry = prime(plan, '', 'alternate')
  assert.equal(entry.pos, start)
  const result = advanceRun(entry, 1e6, virtualInput('', plan), plan)
  assert.deepEqual(result, advanceRun(initial(), 1e6, virtualInput('', plan), plan))
  assert.equal(result.pos, 1663)
  assert.equal(result.phase, 'tripped')
  assert.equal(result.log.at(-1)?.id, 'B09-Q')
  assert.equal(result.log.at(-1)?.result, 'reject')
  assert.equal(pose(result.pos).braceStroke, braceEnd)
  assert.throws(() => pose(result.pos + 0.1), /unverified/)
  for (let i = start; i < result.pos; i += 0.5) {
    const q = pose(i)
    if (q.drawStroke! > drawEnd && q.drawStroke! < sideEnd) assert.equal(q.braceStroke, seated)
    if (q.braceStroke! < seated) assert.equal(q.drawStroke, drawEnd)
    if (q.braceStroke! > seated) assert.equal(q.drawStroke, sideEnd)
  }
  const gates = plan.gates.filter((g) => g.id.startsWith('H-'))
  assert.equal(gates.length, braceEnd)
  for (const g of gates) {
    const a = advanceRun(entry, 1e6, virtualInput(g.id, plan), plan)
    assert.equal(a.phase, 'tripped')
    assert.equal(a.pos, g.at)
    assert.equal(a.log.at(-1)?.result, 'timeout')
  }
  assert.equal(prime(plan, 'D-4', 'alternate').phase, 'tripped')
})
