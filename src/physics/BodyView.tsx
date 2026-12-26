import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, RotateCcw, Scan, Pause, Play } from 'lucide-react'
import {
  AmbientLight,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Plane,
  DoubleSide,
  MeshBasicMaterial,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  bodyMotion,
  decode,
  station,
  slice,
  distortion,
  measure,
  type Motion,
  type Step,
} from './body.ts'
import { verifyHash } from './playback.ts'
import report from './body.json' with { type: 'json' }
import './body.css'

type Row = (typeof report)[number]
type Mode = 'paper' | 'surface' | 'travel'
type Sample = ReturnType<Motion['sample']>

function viewport(host: HTMLElement, motion: Motion, step: Step) {
  const scene = new Scene(),
    renderer = new WebGLRenderer({ antialias: true, alpha: true })
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 700)
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  canvas.setAttribute('aria-label', '连成一体的厚纸模型，可拖动旋转或滚轮缩放')
  host.append(canvas)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.5
  controls.maxZoom = 130
  const geometry = new BufferGeometry()
  const count = motion.skin.length * 9
  const xyz = new Float32BufferAttribute(new Float32Array(count), 3)
  const color = new Float32BufferAttribute(new Float32Array(count), 3)
  geometry.setAttribute('position', xyz)
  geometry.setAttribute('color', color)
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  scene.add(mesh, new AmbientLight(0xffffff, 1.6))
  const lamp = new DirectionalLight(0xfff8ee, 2.35)
  lamp.position.set(-140, 165, 180)
  scene.add(lamp)
  const fill = new DirectionalLight(0xfff9ef, 1.45)
  fill.position.set(60, -90, -120)
  scene.add(fill)
  renderer.localClippingEnabled = true
  const cap = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({ color: 0x582214, side: DoubleSide }),
  )
  cap.frustumCulled = false
  scene.add(cap)
  let current: Vector3[] = []
  function paintCut() {
    if (!cap.visible || !current.length) return
    cap.geometry.dispose()
    cap.geometry = new BufferGeometry()
    cap.geometry.setAttribute(
      'position',
      new Float32BufferAttribute(slice(current, motion, station[step][1]), 3),
    )
  }
  const draw = () => renderer.render(scene, camera)
  controls.addEventListener('change', draw)
  const box = new Box3().setFromPoints(motion.sample(1).p)
  const center = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3())
  const span = Math.max(size.x, size.y) * 1.26
  function resize() {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h)
    camera.right = span * 0.5 * Math.max(1, w / h)
    camera.left = -camera.right
    camera.top = span * 0.5 * Math.max(1, h / w)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    draw()
  }
  function focus(detail: boolean) {
    const [x, y] = station[step]
    material.clippingPlanes = detail ? [new Plane(new Vector3(0, 1, 0), -y)] : []
    cap.visible = detail
    paintCut()
    const target = detail ? new Vector3(x, y, 0) : center
    camera.position.copy(target).add(detail ? new Vector3(0, -190, 12) : new Vector3(-65, 48, 220))
    camera.up.set(0, 1, 0)
    camera.zoom = detail ? span / 10 : 1
    camera.updateProjectionMatrix()
    controls.target.copy(target)
    controls.update()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  focus(false)
  const peak = Math.max(...motion.travel),
    front = new Color('#df361b'),
    back = new Color('#f4e1c6'),
    edge = new Color('#853720')
  const low = new Color('#dedbd1'),
    hot = new Color('#df1c0b'),
    ink = new Color('#162e65'),
    scratch = new Color()
  function paint({ p, u }: Sample, mode: Mode) {
    let k = 0,
      paintIndex = 0
    for (const tri of motion.skin) {
      const j = Math.floor(k / 2)
      const isFace = j < motion.faces.length
      const heat =
        mode === 'surface' && isFace ? distortion(p, u, motion.faces[j], k % 2 ? motion.n : 0) : 0
      for (const i of tri) {
        p[i].toArray(xyz.array, paintIndex)
        const tint =
          mode === 'travel'
            ? scratch.copy(ink).lerp(hot, Math.sqrt(motion.travel[i % motion.n] / peak))
            : mode === 'surface' && isFace
              ? scratch.copy(low).lerp(hot, Math.min(1, heat / 0.25))
              : !isFace
                ? edge
                : k % 2
                  ? back
                  : front
        tint.toArray(color.array, paintIndex)
        paintIndex += 3
      }
      k++
    }
    current = p
    paintCut()
    xyz.needsUpdate = true
    color.needsUpdate = true
    draw()
  }
  return {
    paint,
    focus,
    dispose() {
      observer.disconnect()
      controls.removeEventListener('change', draw)
      controls.dispose()
      geometry.dispose()
      cap.geometry.dispose()
      cap.material.dispose()
      material.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}

// Horizontal cut through the same closed surface as the 3D view.
function section(motion: Motion, { p }: Sample, step: Step) {
  const [x, y] = station[step]
  const { cuts, gaps } = measure(p, motion.skin, x, y)
  const path: string[] = []
  for (const tri of motion.skin) {
    const points: number[][] = []
    for (let k = 0; k < 3; k++) {
      const a = p[tri[k]],
        b = p[tri[(k + 1) % 3]]
      if (a.y < y === b.y < y) continue
      const t = (y - a.y) / (b.y - a.y)
      points.push([a.x - x + t * (b.x - a.x), -a.z - t * (b.z - a.z)])
    }
    if (points.length === 2) path.push('M' + points[0].join(' ') + 'L' + points[1].join(' '))
  }
  return { cuts, gaps, path: path.join('') }
}

const percent = (r: number) => (100 * r).toFixed(2) + '%'
function Viewer({ motion, step, row }: { motion: Motion; step: Step; row: Row }) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof viewport> | null>(null)
  const [t, setT] = useState(1),
    [play, setPlay] = useState(false),
    [mode, setMode] = useState<Mode>('paper')
  const sample = useMemo(() => motion.sample(t), [motion, t])
  const { cuts, gaps, path } = useMemo(() => section(motion, sample, step), [motion, sample, step])
  const { sweep: r, bulk, layers } = row
  const groups = layers[0].center
  const inFront = groups.filter((id) => id === 1).length
  const inBack = groups.filter((id) => id === -1).length
  const bill = groups.length - inFront - inBack
  const stable = layers.every((sample) => !sample.wrong && sample.center.join() === groups.join())
  const [x, y] = station[step]
  useEffect(() => {
    const v = viewport(host.current!, motion, step)
    view.current = v
    return () => {
      view.current = null
      v.dispose()
    }
  }, [motion, step])
  useEffect(() => {
    view.current?.paint(sample, mode)
  }, [sample, mode])
  useEffect(() => {
    if (!play) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now(),
        dt = (now - last) / 3500
      last = now
      setT((v) => Math.min(1, v + dt))
    }, 40)
    return () => clearInterval(id)
  }, [play])
  useEffect(() => {
    if (t === 1) setPlay(false)
  }, [t])
  return (
    <div className="body-workspace">
      <div className="body-stage">
        <div ref={host} className="body-canvas" />
        <div className="body-tool modes">
          {(
            [
              ['paper', '纸张两面'],
              ['surface', '表面变形'],
              ['travel', '节点位移'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="body-tool views-body">
          <button onClick={() => view.current?.focus(true)}>
            <Scan size={17} />
            剖开测线
          </button>
          <button aria-label="重置视角" title="重置视角" onClick={() => view.current?.focus(false)}>
            <RotateCcw size={17} />
          </button>
        </div>
        <div className="body-controls">
          <small>
            {mode === 'paper'
              ? '拖动旋转 · 滚轮缩放 · 右键平移'
              : mode === 'surface'
                ? '灰至红 · 表面最大主应变幅值 0 至 25% 及以上'
                : '蓝至红 · 网格节点在本段的位移 0 至 ' + row.travel.toFixed(3) + ' mm'}
          </small>
          <div>
            <button
              aria-label={play ? '暂停' : '播放末端试动'}
              onClick={() => {
                if (t === 1) setT(0)
                setPlay(!play)
              }}
            >
              {play ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <span>试动起点</span>
            <input
              aria-label="末端试动进度"
              type="range"
              min="0"
              max="1"
              step=".001"
              value={t}
              onChange={(e) => {
                setPlay(false)
                setT(+e.target.value)
              }}
            />
            <span>步末</span>
          </div>
        </div>
      </div>
      <div className="body-readings" role="complementary" aria-label="实体检测结果">
        <h2>
          {step === 9 ? '花瓣折' : '内翻鹤喙'} <span>末端试动</span>
        </h2>
        <p>
          从步末沿前一帧方向试算。固定原纸坐标，节点最大位移 {row.travel.toFixed(3)}{' '}
          mm，尚未覆盖整步。
        </p>
        <h3>测线穿过 {cuts.length / 2} 层纸</h3>
        <svg viewBox="-5.6 -3.5 11.2 7" role="img" aria-label="厚纸实体在测线附近的等比例截面">
          <path d={path} strokeWidth=".023" fill="none" stroke="#282523" />
          <path d="M0 -3.5V3.5" stroke="#de361b" strokeDasharray=".08 .06" strokeWidth=".025" />
          {cuts.map(
            (z, i) =>
              i % 2 === 0 && (
                <path
                  key={i}
                  d={'M0 ' + -z + ' V' + -cuts[i + 1]}
                  stroke="#dc2207"
                  strokeWidth=".12"
                />
              ),
          )}
        </svg>
        <div className="body-line">
          测线上最小净距 <b>{Math.min(...gaps).toFixed(4)} mm</b>
        </div>
        <small>
          X {x} · Y {y} mm　沿 −Z 量取
        </small>
        <div className="body-line">
          层序抽查 {layers.length} 次
          <b>
            {stable
              ? bill
                ? `前颈 ${inFront} · 喙 ${bill} · 后颈 ${inBack}`
                : `前 ${inFront} · 后 ${inBack}`
              : '请核对'}
          </b>
        </div>
        <h3>本段连续检查</h3>
        <div className="body-line">
          边界穿透 / 待定{' '}
          <b>
            {r.failed} / {r.uncertain + r.hinges}
          </b>
        </div>
        <div className="body-line">
          翻转四面体{' '}
          <b>
            {r.inverted} / {r.tetrahedra.toLocaleString('en')}
          </b>
        </div>
        <div className="body-line">
          中面变形上界 <b>{percent(Math.max(...r.strain))}</b>
        </div>
        <div className="body-line">
          厚度投影范围{' '}
          <b>
            {r.gauge[0].toFixed(4)} – {r.gauge[1].toFixed(4)} mm
          </b>
        </div>
        <div className="body-line">
          表面伸长上界 <b className="body-risk">{percent(r.skin[1] - 1)}</b>
        </div>
        <div className="body-line">
          实体内部主伸长比{' '}
          <b className="body-risk">
            {bulk.min.toFixed(2)} – {bulk.max.toFixed(2)} 倍
          </b>
        </div>
        <p className="body-note">
          <b>实物未放行</b>　纸厚标称值为 0.071 mm。内部主伸长比以未折纸张为
          1。局部增厚、拉伸和压缩都过大，材料承受能力未实测。
        </p>
      </div>
    </div>
  )
}

export function BodyView() {
  const step: Step = new URLSearchParams(location.search).get('step') === '17' ? 17 : 9
  const row = report.find((r) => r.step === step)!
  const [motion, setMotion] = useState<Motion>(),
    [error, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all(
      ['a', 'b'].map(async (key, i) => {
        const res = await fetch('./physics/body-' + step + '-' + key + '.bin', {
          signal: controller.signal,
        })
        if (!res.ok) throw Error('missing geometry')
        const data = await res.arrayBuffer()
        await verifyHash(data, row.hash[i])
        return decode(data)
      }),
    )
      .then(([a, b]) => setMotion(bodyMotion(a, b)))
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [row, step])
  return (
    <main className="body-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          {[9, 17].map((s) => (
            <a key={s} href={'?mode=body&step=' + s} aria-current={s === step ? 'page' : undefined}>
              第 {s} 步
            </a>
          ))}
        </nav>
        <a className="mode" href={'?mode=rolling&step=' + step}>
          <ArrowLeft size={16} />
          返回轨迹
        </a>
      </header>
      {motion ? (
        <Viewer motion={motion} step={step} row={row} />
      ) : (
        <p role="status">
          {error ? '无法核对实体数据，请使用本机地址或 HTTPS。' : '正在核对实体网格…'}
        </p>
      )}
    </main>
  )
}
