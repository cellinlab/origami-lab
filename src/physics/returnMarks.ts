import { chart } from './feed.ts'
// The two material marks of the final beak scan, in neck coordinates.
const positive = chart().filter((p) => p.y >= 0)
export const returnMarks = [positive[1791], positive[2119]] as const
