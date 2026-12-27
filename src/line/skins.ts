import * as T from 'three'
import { span } from '../physics/square.ts'
import { type Kami, kamiGauge } from '../physics/kami.ts'
import { fixture as f, lips, bellows, sectors, type Drive } from './handoff.ts'
import { d } from './cycle.ts'

// Evaluate grid(224) by two separable passes. Use exactly the same parity
// diagonals and interpolate the two skins between knots, not their normals.
const n = f.samples,
  N = (n + 1) ** 2,
  cells = 112,
  width = cells + 3
const knots = Array.from({ length: n + 1 }, (_, i) => span((i * cells) / n, cells))
export function vertices(net: Float64Array) {
  const a = new Float64Array(width * (n + 1) * 6),
    out = new Float64Array(N * 6)
  for (let j = 0; j <= n; j++) {
    const v = knots[j]
    for (let i = 0; i < width; i++) {
      const offset = 6 * (j * width + i)
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 3; k++) {
          const x = net[3 * (i * width + v.i + r) + k]
          a[offset + k] += x * v.w[r]
          a[offset + k + 3] += x * v.d[r]
        }
    }
  }
  const p = new T.Vector3(),
    du = new T.Vector3(),
    dv = new T.Vector3()
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const u = knots[i],
        idx = j * (n + 1) + i
      p.set(0, 0, 0)
      du.set(0, 0, 0)
      dv.set(0, 0, 0)
      for (let r = 0; r < 4; r++) {
        const o = 6 * (j * width + u.i + r),
          w = u.w[r],
          b = u.d[r]
        p.x += a[o] * w
        p.y += a[o + 1] * w
        p.z += a[o + 2] * w
        du.x += a[o] * b
        du.y += a[o + 1] * b
        du.z += a[o + 2] * b
        dv.x += a[o + 3] * w
        dv.y += a[o + 4] * w
        dv.z += a[o + 5] * w
      }
      const normal = du
        .cross(dv)
        .normalize()
        .multiplyScalar(kamiGauge / 2)
      p.add(normal).toArray(out, idx * 3)
      p.addScaledVector(normal, -2).toArray(out, (idx + N) * 3)
    }
  return out
}
function indices() {
  const left: number[] = [],
    right: number[] = []
  function tri(i: number, j: number, k: number) {
    // The material diagonal X=0 runs through grid vertices.
    const x = (v: number) => (v % (n + 1)) - Math.floor(v / (n + 1))
    const ids = x(i) + x(j) + x(k) <= 0 ? left : right
    ids.push(i, j, k, N + k, N + j, N + i)
    for (const [u, v] of [
      [i, j],
      [j, k],
      [k, i],
    ]) {
      const border = (u: number, v: number) => u === v && (u === 0 || u === n)
      if (
        border(u % (n + 1), v % (n + 1)) ||
        border(Math.floor(u / (n + 1)), Math.floor(v / (n + 1)))
      )
        ids.push(u, u + N, v + N, u, v + N, v)
    }
  }
  for (let j = 1; j <= n; j++)
    for (let i = 1; i <= n; i++) {
      const k = j * (n + 1) + i,
        b = k - n - 2
      if ((i + j) % 2) {
        tri(b, b + 1, k - 1)
        tri(b + 1, k, k - 1)
      } else {
        tri(b, b + 1, k)
        tri(b, k, k - 1)
      }
    }
  return { all: new T.Uint32BufferAttribute(left.concat(right), 1), half: left.length }
}
export function displaySheet(sheet: Kami, scene: T.Scene) {
  const geo = new T.BufferGeometry(),
    faces = indices()
  geo.setIndex(faces.all)
  const pos = new T.BufferAttribute(new Float32Array(N * 6), 3)
  const colors = new Float32Array(N * 6)
  for (const [offset, c] of [
    [0, 0xe64329],
    [N, 0xffead0],
  ] as const) {
    const col = new T.Color(c)
    for (let i = 0; i < N; i++) col.toArray(colors, 3 * (offset + i))
  }
  geo.setAttribute('position', pos)
  geo.setAttribute('color', new T.BufferAttribute(colors, 3))
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.85 }),
  )
  mesh.position.z = f.datum + d.deck
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
  const cache = new Map<number, Float64Array>()
  function frame(k: number) {
    if (!cache.has(k)) {
      if (cache.size >= 4) cache.delete(cache.keys().next().value!)
      cache.set(k, vertices(sheet.poles(k)))
    }
    return cache.get(k)!
  }
  let last = -1
  function update(q: Drive, cut: boolean) {
    geo.setDrawRange(0, cut ? faces.half : faces.all.count)
    if (q.k === last) return
    const a = frame(Math.floor(q.k)),
      b = frame(Math.ceil(q.k)),
      u = q.k % 1
    for (let i = 0; i < a.length; i++) pos.array[i] = a[i] + (b[i] - a[i]) * u
    pos.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    last = q.k
  }
  const hoses = [true, false].map((top) => {
    const g = new T.BufferGeometry()
    const ids: number[] = []
    for (let j = 0; j < sectors; j++)
      for (let i = 0; i < 2; i++) {
        const a = j * 3 + i,
          b = ((j + 1) % sectors) * 3 + i
        ids.push(a, b, b + 1, a, b + 1, a + 1)
      }
    g.setIndex(ids)
    const p = new T.BufferAttribute(new Float32Array(sectors * 9), 3)
    g.setAttribute('position', p)
    const cup = new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        color: top ? 0x124947 : 0x25383a,
        side: T.DoubleSide,
        roughness: 0.6,
      }),
    )
    cup.position.z = d.deck
    cup.frustumCulled = false
    scene.add(cup)
    return { cup, p }
  })
  function draw(q: Drive, l: Drive, r: Drive, u: number, cut: boolean) {
    update(q, cut)
    const a = lips(sheet, l),
      b = lips(sheet, r)
    hoses.forEach(({ cup, p }, i) => {
      const type = i ? 'lower' : 'upper'
      const points = a[type].map((x, j) => x.lerp(b[type][j], u))
      bellows(q, points, i === 0).forEach((strip, j) =>
        strip.forEach((v, k) => p.setXYZ(3 * j + k, v.x, v.y, v.z)),
      )
      p.needsUpdate = true
      cup.geometry.computeVertexNormals()
      cup.geometry.computeBoundingSphere()
    })
  }
  return {
    draw,
    dispose() {
      for (const obj of [mesh, ...hoses.map((h) => h.cup)]) {
        scene.remove(obj)
        obj.geometry.dispose()
        obj.material.dispose()
      }
    },
  }
}
