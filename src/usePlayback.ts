import { useCallback, useEffect, useRef, useState } from 'react'
import type { Lesson } from './lesson.ts'

export function usePlayback(lesson: Lesson) {
  const total = lesson.steps.length
  // Inspection links can open mid-fold without starting playback.
  const [progress, setProgress] = useState(() => {
    const t = Number(new URLSearchParams(window.location.search).get('step'))
    return t >= 1 && t <= total ? Math.round(t * 1000) / 1000 : total
  })
  const [step, setStep] = useState(Math.ceil(progress))
  const [moving, setMoving] = useState(false)
  const frame = useRef(0),
    current = useRef(progress)
  const paint = useCallback((value: number) => {
    current.current = value
    setProgress(value)
  }, [])
  const pause = useCallback(() => {
    cancelAnimationFrame(frame.current)
    setMoving(false)
  }, [])
  const seek = useCallback(
    (value: number) => {
      pause()
      paint(value)
      setStep(Math.ceil(value))
    },
    [pause, paint],
  )
  const go = useCallback(
    (to: number, replay = false) => {
      if (to < 1 || to > total) return
      pause()
      if (replay) paint(Math.max(1, to - 1))
      // If the next step is requested early, start its motion at the shared pose.
      if (Math.abs(to - current.current) > 1.001) paint(to - Math.sign(to - current.current))
      const from = current.current
      const distance = Math.abs(to - from)
      if (!distance || (!replay && matchMedia('(prefers-reduced-motion: reduce)').matches))
        return seek(to)
      setStep(to)
      setMoving(true)
      const duration = lesson.steps[Math.ceil(Math.max(from, to)) - 1][2] * distance
      const start = performance.now()
      function tick(now: number) {
        const u = Math.min(1, Math.max(0, (now - start) / duration))
        paint(from + (to - from) * u)
        if (u < 1) frame.current = requestAnimationFrame(tick)
        else setMoving(false)
      }
      frame.current = requestAnimationFrame(tick)
    },
    [lesson, paint, pause, seek, total],
  )
  const replay = useCallback(() => {
    if (moving) return pause()
    if (Math.abs(current.current - step) > 0.0001) return go(step)
    go(step, true)
  }, [moving, step, go, pause])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return { step, progress, moving, seek, go, replay }
}
