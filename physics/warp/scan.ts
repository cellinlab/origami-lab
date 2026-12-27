import { history } from '../../src/physics/warp.ts'
import { trials } from '../../src/physics/warpLaw.ts'
import { scanBends } from '../../src/physics/warpScan.ts'
const stages = history(trials[1])
const groups = [0, 24, 48, 72, 96, 168, 216, 264, 324, 384, 408, 468]
let count = 0
function group(from: number, to: number) {
  const result = scanBends(stages, from, to)
  count += result.count
  console.log(JSON.stringify({ from, to, ...result, count }))
}
for (const [i, k] of groups.entries()) {
  const prev = groups[i - 1] ?? -1
  if (prev < k - 1) group(prev + 1, k - 1)
  group(k, k)
}
