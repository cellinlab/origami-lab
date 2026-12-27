import { bow, seatIndex } from './seat.ts'
import { assembly, perTurn } from './sequence.ts'
import { sequenceMesh } from './sequenceMesh.ts'
import { drive, knots } from './feed.ts'
import { kamiGauge } from './kami.ts'
import type { Reform } from './reform.ts'
import { spineMesh, type WrapMap } from './spineMesh.ts'
import { tuckPose, opened, finish } from './tuckMesh.ts'

export const straightIndex = 7 * perTurn

// Retain original planar coordinates on each skin through all seven
// turns. Evaluate the same points on the broad precrease, in double
// precision before the one and only conversion to GPU coordinates.
export function warpStart(source = sequenceMesh()) {
  const rows = source.raw.map(({ x, y, z }) => ({ x, y, z: (Math.sign(z) * kamiGauge) / 2 }))
  const at = assembly(straightIndex).at
  const coords = rows.map(({ x, y, z }) => at(x, y, z))
  function frame(i: number) {
    if (!Number.isInteger(i) || i < 0 || i > straightIndex + knots)
      throw RangeError('assembly index')
    const frame = new Float32Array(rows.length * 3)
    if (i <= straightIndex) {
      const bend = assembly(i)
      rows.forEach(({ x, y, z }, j) => {
        const v = bend.at(x, y, z)
        frame.set([v.a, v.b, v.z], j * 3)
      })
    } else {
      const bend = drive((i - straightIndex) / knots)
      coords.forEach((p, j) => {
        const v = bend.map(p)
        frame.set([v.x, v.y, v.z], j * 3)
      })
    }
    return frame
  }
  return {
    rows,
    count: rows.length,
    faces: source.first.faces,
    steps: straightIndex + knots,
    frame,
  }
}
export function warpMesh(flow?: Reform, bowed = false) {
  if (flow?.pitch) throw Error('wide packet needs spaceMesh')
  const src = sequenceMesh(),
    start = warpStart(src)
  let end: ReturnType<typeof spineMesh> | undefined
  function refined() {
    return (end ??= spineMesh(src, true, undefined, kamiGauge, flow?.wrap))
  }
  function frame(k: number, turn?: WrapMap) {
    const a = tuckPose(k)
    if (a.part === 'tuck') {
      const mesh = refined()
      return { positions: mesh.frame(a.step, turn), faces: mesh.faces, labels: mesh.labels }
    }
    if (bowed && seatIndex(k)) {
      const op = bow(seatIndex(k))
      const positions = new Float32Array(3 * start.count)
      for (let i = 0; i < start.count; i++) {
        const { x, y, z } = op.at(start.rows[i])
        positions[3 * i] = x
        positions[3 * i + 1] = y
        positions[3 * i + 2] = z
      }
      return { positions, faces: start.faces, labels: null }
    }
    return {
      positions: start.frame((a.part === 'second' ? straightIndex : 0) + a.step),
      faces: start.faces,
      labels: null,
    }
  }
  return {
    start,
    refined,
    finalShift: flow?.plane(60),
    columns: src.columns,
    frame,
    opened,
    finish,
  }
}
