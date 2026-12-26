import type { Vector2, Vector3 } from 'three'

export type Lesson = {
  name: string
  steps: readonly (readonly [string, string, number])[]
  material: Vector2[]
  triangles: { ids: number[] }[]
  simulate: (progress: number, check?: boolean) => Vector3[]
  recommended: (progress: number) => Vector3
  // Light and depth tie-break for the visible face of a coplanar stack.
  surface: (index: number, t: number, eye: Vector3, normal: Vector3) => [number, number]
  crease: (a: Vector2, b: Vector2, t: number) => number
  strain?: (points: Vector3[], t: number) => number[]
  grid?: (t: number) => Vector2[]
  fixed?: (t: number) => Vector3[]
  minFrame: (progress: number) => number
  // Optional local framing for small details, in model millimetres.
  detail?: (progress: number) => { vertex: number; width: number; weight: number } | undefined
}
