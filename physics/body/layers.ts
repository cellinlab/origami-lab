import { Triangle, Vector3 } from 'three'
import { triangles, beakSide } from '../../src/models/crane/pattern.ts'
import { station, type Sheet, type Step } from '../../src/physics/body.ts'

// The seed positions at the *end* predate relaxation. Refinement only
// subdivides the original panels. Recover a unique parent from all three
// vertices and reject ambiguity rather than guessing from the final pose.
export function parentTriangle(b: Sheet) {
  const coarse = triangles.map(
    ({ ids }) => new Triangle(b.seed[ids[0]], b.seed[ids[1]], b.seed[ids[2]]),
  )
  const tags = new Map<number, number>()
  function tag(index: number) {
    if (tags.has(index)) return tags.get(index)!
    const v = new Vector3()
    const found = coarse.flatMap((t, k) =>
      b.faces[index].every(
        (i) => t.closestPointToPoint(b.seed[i], v).distanceToSquared(b.seed[i]) < 1e-15,
      )
        ? [k]
        : [],
    )
    if (found.length !== 1) throw Error('ambiguous parent ' + index + ' ' + found)
    tags.set(index, found[0])
    return found[0]
  }
  return tag
}

export function layerTag(b: Sheet) {
  const parent = parentTriangle(b)
  return (index: number) => {
    const face = triangles[parent(index)].face
    const tip = face.facet >= 3 && face.points.some((n) => beakSide(n.local) > 1e-8)
    return face.f * (tip ? 2 : 1)
  }
}

export function layerScanner(b: Sheet, step: Step) {
  const tag = layerTag(b)
  const order = step === 9 ? [1, -1] : [1, 2, -2, -1]
  const expected = step === 9 ? [1, 1, 1, 1, -1, -1] : [1, 1, 2, 2, -2, -2, -1, -1]
  function scan(p: Vector3[], dx: number, dy: number) {
    const hits = []
    for (let i = 0; i < b.faces.length; i++) {
      const ids = b.faces[i],
        A = p[ids[0]],
        B = p[ids[1]],
        C = p[ids[2]]
      if (
        Math.min(A.x, B.x, C.x) > dx ||
        Math.max(A.x, B.x, C.x) < dx ||
        Math.min(A.y, B.y, C.y) > dy ||
        Math.max(A.y, B.y, C.y) < dy
      )
        continue
      const u = (B.x - A.x) * (dy - A.y) - (B.y - A.y) * (dx - A.x)
      const w = (C.x - B.x) * (dy - B.y) - (C.y - B.y) * (dx - B.x)
      const v = (A.x - C.x) * (dy - C.y) - (A.y - C.y) * (dx - C.x)
      const sum = u + v + w
      if (Math.abs(sum) < 1e-11 || Math.min(u / sum, v / sum, w / sum) < 1e-8) continue
      hits.push({ z: (A.z * w + B.z * v + C.z * u) / sum, id: tag(i) })
    }
    return hits.sort((a, b) => b.z - a.z).map((t) => t.id)
  }
  return function check(p: Vector3[], t: number, point: readonly number[] = station[step]) {
    const [x, y] = point
    let covered = 0,
      complete = 0,
      matched = 0,
      wrong = 0
    for (let i = -10; i <= 10; i++)
      for (let j = -10; j <= 10; j++) {
        const signs = scan(p, x + i / 10, y + j / 10)
        if (signs.length === expected.length && signs.every((v, k) => v === expected[k])) matched++
        const ids = signs.map((v) => order.indexOf(v))
        if (ids.length < 2) continue
        covered++
        if (ids.some((id, k) => id < 0 || (k > 0 && ids[k - 1] > id))) wrong++
        else if (new Set(ids).size === order.length) complete++
      }
    return { t, center: scan(p, x, y), covered, complete, matched, wrong }
  }
}

export function layerCheck(a: Sheet, b: Sheet, step: Step) {
  const check = layerScanner(b, step)
  return [0, 0.25, 0.5, 0.75, 1].map((t) =>
    check(
      a.x.map((v, i) => v.clone().lerp(b.x[i], t)),
      t,
    ),
  )
}
