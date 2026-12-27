import { useState, useEffect } from 'react'
import { type Motion, type Step, bodyMotion, decode } from './body.ts'
import { verifyHash } from './playback.ts'
import report from './body.json' with { type: 'json' }
import paths from './paths.json' with { type: 'json' }
import { trajectory, unpack, type Track } from './path.ts'
import { refine, type Plan } from './round.ts'
import plans from './patches.json' with { type: 'json' }
import rounds from './rounds.json' with { type: 'json' }
import corrected from './beak.json' with { type: 'json' }
import { correct } from './beak.ts'
import { directors } from './directors.ts'
import directorReport from './directors.json' with { type: 'json' }
import joined from './join.json' with { type: 'json' }
import fan from './fan.json' with { type: 'json' }
import { adjust } from './fan.ts'
export type Row =
  | (typeof fan)[number]
  | (typeof corrected)[number]
  | (typeof rounds)[number]
  | (typeof report)[number]
  | (typeof paths)[number]
export function useBodyTrack() {
  const params = new URLSearchParams(location.search)
  const step: Step = params.get('step') === '17' ? 17 : 9
  const mode = params.get('mode')
  const rounded = mode === 'round'
  const extended = mode === 'path' || rounded
  const row = report.find((r) => r.step === step)!
  const beak = rounded && step === 17 && params.get('before') !== '1' ? corrected[0] : undefined
  const prior = params.get('before')
  const joint = rounded && !prior && params.get('joint') === '1'
  const fitted = joint && params.get('original') !== '1'
  const fit = fitted ? directorReport.find((r) => r.step === step) : undefined
  const edit =
    rounded && prior !== '1' && prior !== '2'
      ? (joint ? joined : fan).find((r) => r.step === step)
      : undefined
  const updated = fit ?? edit ?? beak ?? rounds.find((r) => r.step === step)!
  const route = rounded ? updated : paths.find((r) => r.step === step)!
  const [track, setTrack] = useState<Track>()
  const [motion, setMotion] = useState<Motion>(),
    [error, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load(name: string, hash: string) {
      const res = await fetch('./physics/' + name + '.bin', { signal: controller.signal })
      if (!res.ok) throw Error('missing geometry')
      const data = await res.arrayBuffer()
      await verifyHash(data, hash)
      return data
    }
    const unzip = async (data: ArrayBuffer) => {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
      return new Response(stream).arrayBuffer()
    }
    Promise.all([
      extended ? load('path-' + step, route.hash) : load('body-' + step + '-a', row.hash[0]),
      load('body-' + step + '-b', row.hash[1]),
      beak ? load('beak', beak.beak.hash).then(unzip) : undefined,
      edit ? load((joint ? 'join-' : 'fan-') + step, edit.fan.hash).then(unzip) : undefined,
      fit ? load('directors-' + step, fit.directors.hash).then(unzip) : undefined,
    ])
      .then(async ([data, end, delta, patch, layer]) => {
        const b = decode(end)
        if (!extended) {
          setMotion(bodyMotion(decode(data), b))
          return
        }
        const raw = unpack(await unzip(data), b, step)
        const source = delta ? correct(raw, delta) : raw
        const path = patch ? adjust(source, step, patch) : source
        if (path.count !== route.count || path.pivot !== route.pivot) throw Error('route mismatch')
        if (!controller.signal.aborted) {
          const plan = plans[step] as Plan
          if (rounded)
            await verifyHash(
              new TextEncoder().encode(JSON.stringify(plan)).buffer,
              updated.refinement.planHash,
            )
          if (controller.signal.aborted) return
          const refined = rounded ? refine(path, plan) : path
          const ready = layer ? directors(refined, step, layer) : refined
          setTrack(ready)
          setMotion(trajectory(ready))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [row, step, route, extended, rounded, updated, beak, edit, joint, fit])

  return { step, mode, joint, fitted, motion, track, row: extended ? route : row, error }
}
