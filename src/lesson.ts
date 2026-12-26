import type { Vector2, Vector3 } from 'three'

export type Lesson = {
  name: string
  steps: readonly (readonly [string, string, number])[]
  material: Vector2[]
  triangles: { ids: number[] }[]
  simulate: (progress: number, check?: boolean) => Vector3[]
  recommended: (progress: number) => Vector3
  // Light and depth tie-break for the visible face of a coplanar stack.
  surface: (index: number, t: number, eye: Vector3) => [number, number]
  crease: (a: Vector2, b: Vector2, t: number) => number
  minFrame: (progress: number) => number
}
