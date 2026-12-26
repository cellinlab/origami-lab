import { H, beakSide, tilt, triangles } from './pattern.ts'
import { beakStart } from './fold.ts'

// A signed rank is measured along the material normal, *not* camera Z.
// Thus a folded packet keeps its internal order when it turns over.
// Each piece is split at the crease, so one interior witness classifies it.
const pieces = triangles.map(({ face }) => {
  const { s, f, facet, turned, points } = face
  const flatY = points.reduce((sum, p) => sum + p.flat.y, 0) / points.length
  const leg = facet >= 3 && points.some(({ local: p }) => p.y + tilt(s) * p.x < H - 1e-8)
  const tip = leg && s < 0 && points.some(({ local: p }) => beakSide(p) > 1e-8)
  return { s, f, facet, turned, cap: flatY > H + 1e-8, leg, tip }
})

export function layerOffset(i: number, t: number) {
  // Fold the diagonals towards the coloured side, the midlines away.
  if (t <= 5) return t < 3 ? -1 : 1
  const { s, f, facet, turned, cap, leg, tip } = pieces[i]
  // Change depth groups away from flat contact (mid-turn), so a tiny
  // opening angle never sends a page behind the entire stationary stack.
  const front = f > 0
  if (t < (front ? 8 + 2 / 3 : 9.75)) {
    const outer = facet < 3
    const sign = outer ? 1 : -1
    const rank = outer ? 4 : 1
    // The top triangle rolls over the entire stack, including the rear.
    if (t > 7.25 && t < 7.75 && cap) return -f * sign * (16 - f * rank)
    const kite = front ? t > 6.5 && t < 8 + 1 / 6 : t > 9.125 && t < 9.375
    if (kite && facet === 2) return -6
    if (kite && facet === 3) return 7
    return sign * rank
  }

  // Petal: the wing return covers the lifted wing, then the cap.
  // Narrowing folds reverse the packet and place it above the unturned half.
  const narrowed = turned && t > (front ? 10.5 : 11.5)
  const order = [2, 3, 4, 2, 1][facet]
  const rank = narrowed ? 9 - order : order
  const sign = [1, -1, 1, 1, -1][facet] * (narrowed ? -1 : 1)
  if (!leg || t <= (s > 0 ? 13 : 15)) return sign * (24 + rank)

  // Neck/tail close between the body pages. The beak first creases over
  // BOTH pages, opens again, and only then tucks inside the closed neck.
  const inside = 20 - rank
  const precrease = (t - 16) / (beakStart - 16)
  if (tip && precrease > 0.25 && precrease < 0.75) return f * sign * (56 - f * inside)
  if (tip && t >= (beakStart + 17) / 2) return sign * (1 + rank)
  return -sign * inside
}
