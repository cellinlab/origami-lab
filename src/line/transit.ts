// B11 preliminary sizing only. Loads per sole are in N, lengths in mm.
// Both heads are placed at full eccentricity. The cassette and the two
// shoes are centred on the 6 mm strip. Exclude the outer mm on each side
// of the contact, and do not credit self-weight toward the restoring pair.
import { indices } from './skins.ts'
import { station, surveyZ } from './preform.ts'
export function support(preload = 8, seconds = 2.5, mu = 0.25, headGrams = 30) {
  if (
    ![preload, seconds, mu, headGrams].every(Number.isFinite) ||
    preload < 0 ||
    seconds <= 0 ||
    mu <= 0 ||
    headGrams <= 0
  )
    throw RangeError('transfer load')
  const paper = (0.15 ** 2 * 65) / 1000,
    heads = (2 * headGrams) / 1000
  const steel = (6 * 12 * 120 + 2 * 6 * 30 * 5) * 7.85e-6
  const mass = steel + paper + heads
  // For x = 280(3u²-2u³), u=t/T. Use 120 mm above the deck for
  // the complete mass for the acceleration term, in either direction.
  const acceleration = (6 * 0.28) / seconds ** 2
  const lateral = mass * acceleration
  const roll = (heads + paper) * 9.80665 * 30 + lateral * 120
  const tipping = roll / (2 * 2)
  const sliding = lateral / (2 * mu)
  const need = Math.max(sliding, tipping)
  return {
    mass,
    seconds,
    acceleration,
    mu,
    lateral,
    roll,
    sliding,
    tipping,
    preload,
    need,
    pass: preload > need,
  }
}

// Upper bounds over all triangles whose XY box meets the tool's bounding
// square. Conservative in plan, includes walls and both skins. The same
// sheet and orientation persist throughout the crossing and probe stroke.
export function survey(skin: Float64Array, z = surveyZ) {
  const tri = indices().all.array
  let highest = -Infinity,
    local = -Infinity,
    count = 0
  for (let i = 0; i < tri.length; i += 3) {
    const a = 3 * tri[i],
      b = 3 * tri[i + 1],
      c = 3 * tri[i + 2]
    const top = station.land - Math.min(skin[a + 2], skin[b + 2], skin[c + 2])
    highest = Math.max(highest, top)
    if (
      Math.min(skin[a], skin[b], skin[c]) > 2.5 ||
      Math.max(skin[a], skin[b], skin[c]) < -2.5 ||
      Math.min(skin[a + 1], skin[b + 1], skin[c + 1]) > -29.5 ||
      Math.max(skin[a + 1], skin[b + 1], skin[c + 1]) < -34.5
    )
      continue
    local = Math.max(local, top)
    count++
  }
  const gap = z - local
  if (!count || !(gap > 0) || !Number.isFinite(highest)) throw Error('probe into sample')
  return { local, highest, count, gap, parked: 170 - highest }
}
