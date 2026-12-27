import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Box,
  ChevronRight,
  ChevronLeft,
  Maximize,
  Minimize,
  Minus,
  Mouse,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react'
import { Inspector } from './physics/Inspector.tsx'
import { makeScene, views } from './scene.ts'
import { usePlayback } from './usePlayback.ts'
import type { Lesson } from './lesson.ts'

const num = (n: number) => String(n).padStart(2, '0')
function Github() {
  return (
    <a
      aria-label="GitHub 源码"
      href="https://github.com/cellinlab/origami-lab"
      target="_blank"
      rel="noopener noreferrer"
    >
      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
        <path d="M12 .6a11.7 11.7 0 0 0-3.7 22.8c.59.11.8-.25.8-.56v-2.2c-3.28.7-3.96-1.38-3.96-1.38-.54-1.36-1.31-1.72-1.31-1.72-1.07-.73.08-.72.08-.72 1.18.08 1.8 1.22 1.8 1.22 1.04 1.8 2.74 1.28 3.41.98.11-.76.41-1.28.75-1.57-2.62-.3-5.36-1.31-5.36-5.8 0-1.28.45-2.33 1.2-3.15-.12-.3-.52-1.49.12-3.1 0 0 .98-.31 3.22 1.2a11.52 11.52 0 0 1 5.86 0c2.24-1.51 3.22-1.2 3.22-1.2.64 1.61.24 2.8.12 3.1.76.82 1.21 1.87 1.21 3.15 0 4.5-2.75 5.49-5.38 5.79.43.37.8 1.08.8 2.18v3.22c0 .31.21.68.81.56A11.7 11.7 0 0 0 12 .6Z" />
      </svg>
    </a>
  )
}

export function App({ lesson }: { lesson: Lesson }) {
  const { steps } = lesson,
    total = steps.length
  const { step, progress, moving, seek, go, replay } = usePlayback(lesson)
  const [heading, detail] = steps[step - 1]
  const dragStart = useRef(0)
  const [view, setView] = useState(0)
  const [heat, setHeat] = useState(!!lesson.strain)
  const [menu, setMenu] = useState(false)
  const [full, setFull] = useState(false)
  const [error, setError] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<ReturnType<typeof makeScene> | null>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  const resumed = !moving && Math.abs(progress - step) > 0.0001
  const action = moving ? '暂停' : resumed ? '继续' : '重播本步'
  const final = step === total
  useEffect(() => {
    try {
      scene.current = makeScene(lesson, canvas.current!, () => setView(0))
    } catch (e) {
      console.error(e)
      setError(true)
    }
    return () => scene.current?.dispose()
  }, [lesson])
  useEffect(() => scene.current?.frame(progress, heat), [progress, heat])
  function choose(i: number) {
    setMenu(false)
    setView(i)
    scene.current?.view(i)
  }
  function toggleFull() {
    const stage = canvas.current!.parentElement!
    if (document.fullscreenElement) void document.exitFullscreen()
    else if (full) setFull(false)
    else if (stage.requestFullscreen) void stage.requestFullscreen().catch(() => setFull(true))
    else setFull(true)
  }
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement)
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') {
        setMenu(false)
        setFull(false)
      }
      if (e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowLeft') go(step - 1)
      if (e.key === 'ArrowRight') go(step + 1)
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        replay()
      }
    }
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [go, step, replay])
  function jump(i: number) {
    drawer.current?.close()
    seek(i)
    choose(0)
  }
  return (
    <main
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.views')) setMenu(false)
      }}
    >
      <header>
        <h1>
          <img alt="" src="./crane.svg" />
          折纸实验室
        </h1>
        <span className="model">{lesson.name}</span>
        <a className="line-entry" href="?mode=line&batch=1">
          折鹤流水线
        </a>
        <a
          className="mode"
          href={'?step=' + progress.toFixed(6) + (lesson.strain ? '' : '&mode=rolling')}
        >
          {lesson.strain ? '返回教程' : '纸厚实验'}
        </a>
        <button
          className="list"
          onClick={() => {
            if (moving) replay()
            drawer.current?.showModal()
          }}
        >
          <BookOpen />
          折叠步骤
        </button>
        <Github />
      </header>
      <section aria-label="三维折纸" className={'stage' + (full ? ' full' : '')}>
        <canvas ref={canvas} aria-label={lesson.name + '三维模型，拖动旋转，滚轮缩放'} />
        {error && <p role="alert">无法启动三维视图，请在启用 WebGL 2 的浏览器中打开。</p>}
        <div className="views">
          <button onClick={() => setMenu(!menu)} aria-expanded={menu}>
            <Box size={26} />
            {views[view]}
            <ChevronRight size={18} />
          </button>
          {menu && (
            <div className="menu">
              {views.map((v, i) => (
                <button key={v} aria-pressed={i === view} onClick={() => choose(i)}>
                  {v}
                </button>
              ))}
            </div>
          )}
        </div>
        <aside aria-label="视图工具">
          <button aria-label="放大" title="放大" onClick={() => scene.current?.zoom(1.2)}>
            <Plus />
          </button>
          <button aria-label="缩小" title="缩小" onClick={() => scene.current?.zoom(1 / 1.2)}>
            <Minus />
          </button>
          <button aria-label="重置视角" title="重置视角" onClick={() => choose(0)}>
            <RotateCcw />
          </button>
          <button
            aria-label={full ? '退出全屏' : '全屏'}
            title={full ? '退出全屏' : '全屏'}
            onClick={toggleFull}
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        </aside>
        {lesson.strain && (
          <Inspector
            lesson={lesson}
            t={progress}
            jump={jump}
            heat={heat}
            toggle={() => setHeat(!heat)}
          />
        )}
        {lesson.strain ? (
          <div className="hint warning">实验轨迹 · 实物未验证</div>
        ) : (
          <div className="hint">
            <Mouse size={22} />
            <span>拖动旋转 · 滚轮缩放</span>
          </div>
        )}
      </section>
      <footer>
        <div className="timeline">
          <div className="track">
            <div style={{ width: ((progress - 1) / (total - 1)) * 100 + '%' }} />
          </div>
          {steps.map(([title], i) => (
            <button
              key={title}
              title={title}
              aria-label={num(i + 1) + ' ' + title}
              aria-current={step === i + 1 ? 'step' : undefined}
              className={progress >= i + 1 ? 'done' : ''}
              onClick={() => jump(i + 1)}
            >
              <i />
            </button>
          ))}
          <input
            aria-label="拖动查看折叠过程"
            type="range"
            min="1"
            max={total}
            value={progress}
            step="0.001"
            onPointerDown={(e) => {
              dragStart.current = e.clientX
            }}
            onChange={(e) => seek(+e.target.value)}
            onPointerUp={(e) => {
              const value = +e.currentTarget.value
              if (
                Math.abs(dragStart.current - e.clientX) < 3 &&
                Math.abs(value - Math.round(value)) < 0.32
              )
                jump(Math.round(value))
            }}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault()
                go(step + (e.key === 'ArrowLeft' ? -1 : 1))
              }
            }}
          />
        </div>
        <section className="dock">
          <div className="counter">
            <strong>{num(step)}</strong>
            <span>/ {total}</span>
          </div>
          <div className="instruction" aria-live="polite">
            <h2>{heading}</h2>
            <p>{detail}</p>
          </div>
          <nav aria-label="教程控制">
            <button
              className="replay"
              title={action}
              aria-label={action}
              disabled={step === 1 && !moving && !resumed}
              onClick={replay}
            >
              {moving ? <Pause /> : resumed ? <Play /> : <RefreshCw />}
            </button>
            <button disabled={step === 1} onClick={() => go(step - 1)}>
              <ChevronLeft />
              上一步
            </button>
            <button className="next" onClick={() => (final ? jump(1) : go(step + 1))}>
              {final ? (
                <>
                  <RotateCw />
                  重新开始
                </>
              ) : (
                <>
                  下一步
                  <ChevronRight />
                </>
              )}
            </button>
          </nav>
        </section>
      </footer>
      <dialog
        ref={drawer}
        aria-label="折叠步骤"
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close()
        }}
      >
        <div className="panel">
          <div className="top">
            <h2>折叠步骤</h2>
            <button aria-label="关闭" onClick={() => drawer.current?.close()}>
              <X />
            </button>
          </div>
          {steps.map(([name], i) => (
            <button
              key={name}
              aria-current={step === i + 1 ? 'step' : undefined}
              onClick={() => jump(i + 1)}
            >
              <b>{num(i + 1)}</b>
              {name}
              <ChevronRight size={16} />
            </button>
          ))}
          <p>
            150 × 150 mm 方纸 · {lesson.strain ? '0.071 mm 中面接触实验' : '零厚度刚性折纸模型'}
            <br />
            用方向键逐步查看，空格暂停或重播。拖动进度条可停在两步之间。
          </p>
        </div>
      </dialog>
    </main>
  )
}
