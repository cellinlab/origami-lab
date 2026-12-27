// Split shared edges consistently on both skins and on the cut rims.
// Callers append exactly one child point to their data when bisect returns true.
export function subdivide(
  start: number[],
  count: number,
  bisect: (i: number, j: number) => boolean,
) {
  const parents: [number, number][] = []
  let faces = start
  for (let step = 0; step < 8; step++) {
    const out: number[] = []
    const memo = new Map<number, number>()
    function split(i: number, j: number) {
      const key = Math.min(i, j) * 2 ** 26 + Math.max(i, j)
      const had = memo.get(key)
      if (had != null) return had
      if (!bisect(i, j)) return -1
      const k = count + parents.length
      parents.push([i, j])
      memo.set(key, k)
      return k
    }
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]]
      const x = split(a, b),
        y = split(b, c),
        z = split(c, a)
      function one(a: number, b: number, c: number, x: number) {
        out.push(a, x, c, x, b, c)
      }
      function two(a: number, b: number, c: number, x: number, y: number) {
        out.push(a, x, c, x, b, y, x, y, c)
      }
      if (x < 0 && y < 0 && z < 0) out.push(a, b, c)
      else if (x >= 0 && y >= 0 && z >= 0) out.push(a, x, z, x, b, y, z, y, c, x, y, z)
      else if (x >= 0 && y >= 0) two(a, b, c, x, y)
      else if (y >= 0 && z >= 0) two(b, c, a, y, z)
      else if (z >= 0 && x >= 0) two(c, a, b, z, x)
      else if (x >= 0) one(a, b, c, x)
      else if (y >= 0) one(b, c, a, y)
      else one(c, a, b, z)
    }
    faces = out
    if (!memo.size) break
  }
  if (count + parents.length >= 2 ** 26) throw Error('oversized refinement')
  return { faces, parents }
}
