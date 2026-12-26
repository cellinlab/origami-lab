// Record the same material IDs and millimetre positions consumed by the viewer.
import { crane } from '../src/models/crane/index.ts'
import { layerOffset } from '../src/models/crane/layers.ts'
import { mm } from '../src/models/crane/pattern.ts'

const step = Number(process.argv[2])
if (process.argv.length !== 3 || !Number.isFinite(step) || step < 1 || step > crane.steps.length) {
  console.error('Usage: npm run --silent pose -- <step between 1 and 18>')
  process.exitCode = 1
} else {
  const pose = crane.simulate(step, true)
  console.log(
    JSON.stringify({
      model: 'crane',
      step,
      unit: 'mm',
      axes: 'right-handed, +Y up, +Z toward front',
      materialXY: crane.material.map((v) => [v.x * mm, v.y * mm]),
      positions: pose.map((p) => p.toArray()),
      triangles: crane.triangles.map((t) => t.ids),
      layerRanks: crane.triangles.map((_, i) => layerOffset(i, step)),
    }),
  )
}
