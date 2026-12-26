import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  RotateCcw,
  Scan,
  Pause,
  Play,
  ChevronLeft,
  ChevronRight,
  Focus,
} from 'lucide-react'
import {
  AmbientLight,
  CylinderGeometry,
  SphereGeometry,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Plane,
  DoubleSide,
  MeshBasicMaterial,
  Float32BufferAttribute,
  Uint32BufferAttribute,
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
import paths from './paths.json' with { type: 'json' }
import { trajectory, unpack, follow, supports, type Track } from './path.ts'
import { refine, type Plan } from './round.ts'
import wedges from './wedges.json' with { type: 'json' }
import plans from './patches.json' with { type: 'json' }
import rounds from './rounds.json' with { type: 'json' }
import corrected from './beak.json' with { type: 'json' }
import { correct } from './beak.ts'
import { JoinView } from './JoinView.tsx'
import joined from './join.json' with { type: 'json' }
import fan from './fan.json' with { type: 'json' }
import { adjust } from './fan.ts'
import { RegionOrder, repeatedLine } from './RegionOrder.tsx'
import { LayerOrder, example } from './LayerOrder.tsx'
import { HistoryView } from './HistoryView.tsx'
import { FiberView } from './FiberView.tsx'
import { TraceView } from './TraceView.tsx'
import { FanMotion } from './FanMotion.tsx'
import { BeakMotion } from './BeakMotion.tsx'
import { Refinement } from './Refinement.tsx'
import { StripView } from './StripView.tsx'
import './body.css'

type Row =
  | (typeof fan)[number]
  | (typeof corrected)[number]
  | (typeof rounds)[number]
  | (typeof report)[number]
  | (typeof paths)[number]
type Mode = 'bends' | 'paper' | 'surface' | 'travel'
type Sample = ReturnType<Motion['sample']>

function viewport(host: HTMLElement, motion: Motion, step: Step, track?: Track) {
  const scene = new Scene(),
    renderer = new WebGLRenderer({ antialias: true, alpha: true })
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 700)
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  canvas.setAttribute('aria-label', '连成一体的厚纸模型，可拖动旋转或滚轮缩放')
  host.append(canvas)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.5
  controls.maxZoom = 650
  const geometry = new BufferGeometry()
  const count = motion.skin.length * 9
  const xyz = new Float32BufferAttribute(new Float32Array(count), 3)
  const visible = new Uint32BufferAttribute(new Uint32Array(count / 3), 1)
  geometry.setIndex(visible)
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
  // A measurement overlay. Draw only when the requested pair is tracked.
  const marker = new MeshBasicMaterial({ color: 0x064e7b, depthTest: false, depthWrite: false })
  const pin = new SphereGeometry(0.007, 16, 12)
  const rod = new CylinderGeometry(0.002, 0.002, 1, 10)
  const above = new Mesh(pin, marker),
    below = new Mesh(pin, marker),
    ruler = new Mesh(rod, marker)
  const up = new Vector3(0, 1, 0)
  for (const mark of [above, below, ruler]) {
    mark.visible = false
    mark.renderOrder = 10
    scene.add(mark)
  }
  let pair = -1
  function markPair(p: Vector3[]) {
    above.visible = below.visible = ruler.visible = pair >= 0
    if (pair < 0) return
    const a = p[pair],
      b = p[pair + motion.n]
    above.position.copy(a)
    below.position.copy(b)
    ruler.position.copy(a).lerp(b, 0.5)
    ruler.scale.y = a.distanceTo(b)
    ruler.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize())
  }
  let current: Vector3[] = []
  let line: readonly number[] = station[step]
  function paintCut() {
    if (!cap.visible || !current.length) return
    cap.geometry.dispose()
    cap.geometry = new BufferGeometry()
    cap.geometry.setAttribute(
      'position',
      new Float32BufferAttribute(slice(current, motion, line[1]), 3),
    )
  }
  const draw = () => renderer.render(scene, camera)
  controls.addEventListener('change', draw)
  const box = new Box3().setFromPoints(motion.sample(1).p)
  if (track) {
    const v = new Vector3()
    for (const points of track.series)
      for (let i = 0; i < motion.n; i++) box.expandByPoint(v.fromArray(points, 3 * i))
  }
  const center = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3())
  const span = Math.max(size.x, size.y, size.z) * 1.26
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
  let following: number[] = []
  const bands = new Set((track as ReturnType<typeof refine> | undefined)?.bands)
  const teal = new Color('#0a756e')
  // Only isolate material neighbours in the renderer. Measurements and
  // collision tests always use the entire closed, uncut surface.
  function isolate(ids: number[], neighbors = true) {
    const near = new Set(ids)
    if (neighbors && ids.length === 1) for (let k = ids[0] - 3; k <= ids[0] + 3; k++) near.add(k)
    let m = 0
    motion.skin.forEach((face, j) => {
      if (ids.length && !face.some((i) => near.has(i % motion.n))) return
      for (let k = 0; k < 3; k++) visible.setX(m++, j * 3 + k)
    })
    visible.needsUpdate = true
    geometry.setDrawRange(0, m)
  }
  function focus(detail: boolean, head = false) {
    pair = -1
    markPair(current)
    isolate([])
    following = []
    camera.near = 0.1
    camera.far = 700
    host.classList.remove('tracking')
    const [x, y] = line
    material.clippingPlanes = detail ? [new Plane(new Vector3(0, 1, 0), -y)] : []
    cap.visible = detail
    paintCut()
    const target = detail ? new Vector3(x, y, 0) : head ? new Vector3(-44, 54, 0) : center
    camera.position
      .copy(target)
      .add(
        detail
          ? new Vector3(0, -190, 12)
          : head
            ? new Vector3(-25, 9, 220)
            : new Vector3(-65, 48, 220),
      )
    camera.up.set(0, 1, 0)
    camera.zoom = detail ? span / 10 : head ? span / 52 : 1
    camera.updateProjectionMatrix()
    controls.target.copy(target)
    controls.update()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  focus(false, !!track && step === 17)
  const peak = Math.max(...motion.travel),
    front = new Color('#df361b'),
    back = new Color('#f4e1c6'),
    edge = new Color('#853720')
  const low = new Color('#dedbd1'),
    hot = new Color('#df1c0b'),
    ink = new Color('#162e65'),
    scratch = new Color()
  function aim(p: Vector3[]) {
    const target = new Vector3()
    for (const i of following) target.add(p[i]).add(p[i + motion.n])
    target.divideScalar(following.length * 2)
    const delta = target.sub(controls.target)
    controls.target.add(delta)
    camera.position.add(delta)
  }
  function locate(indices: number[], pose = current) {
    if (!current.length) return
    focus(false)
    following = indices
    isolate(indices)
    aim(pose)
    const direction = indices
      .reduce((v, i) => v.add(pose[i]).sub(pose[i + motion.n]), new Vector3())
      .normalize()
    camera.position.copy(controls.target).addScaledVector(direction, 200)
    camera.near = 198
    camera.far = 202
    // The critical hinge is less than half a millimetre long. Size the
    // local view from its actual material segment, including both skins.
    if (indices.length === 2) {
      const mid = (i: number) => pose[i].clone().lerp(pose[i + motion.n], 0.5)
      const length = mid(indices[0]).distanceTo(mid(indices[1]))
      camera.zoom = Math.min(controls.maxZoom, span / Math.max(0.85, 3 * length))
    } else if (indices.length === 3) {
      const r = Math.max(...indices.map((i) => pose[i].distanceTo(controls.target)))
      const depth = Math.max(2, r * 1.2)
      camera.near = 200 - depth
      camera.far = 200 + depth
      camera.zoom = Math.min(controls.maxZoom, span / Math.max(0.8, 2.6 * r))
    } else camera.zoom = Math.min(115, span / 2.6)
    camera.updateProjectionMatrix()
    host.classList.add('tracking')
    controls.update()
    draw()
  }
  function gaugeView(i: number, pose: Vector3[]) {
    locate([i], pose)
    pair = i
    isolate([i], false)
    markPair(pose)
    const d = pose[i]
      .clone()
      .sub(pose[i + motion.n])
      .normalize()
    const eye = d
      .clone()
      .cross(Math.abs(d.z) < 0.8 ? new Vector3(0, 0, 1) : up)
      .normalize()
    camera.position.copy(controls.target).addScaledVector(eye, 200)
    camera.zoom = Math.min(controls.maxZoom, span / 0.56)
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  function paint({ p, u }: Sample, mode: Mode, next: readonly number[]) {
    if (cap.visible && material.clippingPlanes?.length) {
      const delta = new Vector3(next[0] - line[0], next[1] - line[1], 0)
      material.clippingPlanes[0].constant = -next[1]
      controls.target.add(delta)
      camera.position.add(delta)
    }
    if (following.length) aim(p)
    line = next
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
          mode === 'bends' && isFace
            ? bands.has(j)
              ? teal
              : low
            : mode === 'travel'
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
    markPair(p)
    current = p
    paintCut()
    xyz.needsUpdate = true
    color.needsUpdate = true
    draw()
  }
  return {
    paint,
    focus,
    locate,
    gaugeView,
    dispose() {
      pin.dispose()
      rod.dispose()
      marker.dispose()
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
function section(motion: Motion, { p }: Sample, [x, y]: readonly number[]) {
  let measurement
  try {
    measurement = measure(p, motion.skin, x, y)
  } catch (e) {
    if (!(e instanceof Error && e.message === 'ambiguous measurement')) throw e
  }
  const { cuts, gaps } = measurement ?? { cuts: [], gaps: [] }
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
  return { cuts, gaps, path: path.join(''), ambiguous: !measurement }
}

const percent = (r: number) => (100 * r).toFixed(2) + '%'
function Viewer({
  joint,
  motion,
  step,
  row,
  track,
}: {
  motion: Motion
  step: Step
  joint: boolean
  row: Row
  track?: Track
}) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<typeof viewport> | null>(null)
  const [t, setT] = useState(() => {
      const value = Number(new URLSearchParams(location.search).get('time') ?? '1')
      return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 1
    }),
    [play, setPlay] = useState(false),
    [mode, setMode] = useState<Mode>('paper')
  const sample = useMemo(() => motion.sample(t), [motion, t])
  const [fixed, setFixed] = useState(false)
  const [offset, setOffset] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const line = useMemo(() => {
    const [x, y] = track && !fixed ? follow(track, step, t) : station[step]
    const w = repeat ? repeatedLine(step) : offset ? example(step, joint) : undefined
    return [x + (w?.x ?? 0), y + (w?.y ?? 0)] as const
  }, [track, step, t, fixed, offset, joint, repeat])
  const { cuts, gaps, path, ambiguous } = useMemo(
    () => section(motion, sample, line),
    [motion, sample, line],
  )
  const extent = Math.max(3.5, ...cuts.map((z) => Math.abs(z) * 1.05))
  const scale = extent / 3.5
  const spans = (track?.count ?? 2) - 1
  const index = t * spans
  const seek = (k: number) => {
    setPlay(false)
    setT(Math.min(1, Math.max(0, k / spans)))
  }
  const route = 'sample' in row ? row : undefined
  const mid = (i: number) => sample.p[i].clone().lerp(sample.p[i + motion.n], 0.5)
  function locate(edge: number[]) {
    setPlay(false)
    setMode('paper')
    view.current?.locate(edge, sample.p)
  }
  function sharpest() {
    if (!route) return
    seek(route.crease.frame)
    setMode('surface')
    view.current?.locate(route.crease.edge, motion.sample(route.crease.frame / spans).p)
  }
  function peak() {
    if (!route) return
    const frame = route.bulk.peakFrame
    seek(frame)
    setMode('surface')
    view.current?.locate(
      motion.faces[Math.floor(route.bulk.peakTet / 3)],
      motion.sample(frame / spans).p,
    )
  }
  const refinement = 'refinement' in row ? row.refinement : undefined
  const wedge =
    'fan' in row
      ? row.fan.wedge
      : 'beak' in row
        ? row.beak.wedge
        : refinement
          ? wedges.find((w) => w.step === step)
          : undefined
  const support = useMemo(() => (track ? supports(track, step) : undefined), [track, step])
  const error = route
    ? sample.p[route.tip]
        .clone()
        .lerp(sample.p[route.tip + motion.n], 0.5)
        .distanceTo(new Vector3().fromArray(route.goal))
    : 0
  const { sweep: r, bulk } = row
  const layers = 'layers' in row ? row.layers : []
  const groups = layers[0]?.center ?? []
  const inFront = groups.filter((id) => id === 1).length
  const inBack = groups.filter((id) => id === -1).length
  const bill = groups.length - inFront - inBack
  const stable = layers.every((sample) => !sample.wrong && sample.center.join() === groups.join())
  const [x, y] = line
  useEffect(() => {
    const v = viewport(host.current!, motion, step, track)
    view.current = v
    return () => {
      view.current = null
      v.dispose()
    }
  }, [motion, step, track])
  useEffect(() => {
    view.current?.paint(sample, mode, line)
  }, [sample, mode, line])
  useEffect(() => {
    if (!play) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now(),
        dt = (now - last) / (track ? 8500 : 3500)
      last = now
      setT((v) => Math.min(1, v + dt))
    }, 40)
    return () => clearInterval(id)
  }, [play, track])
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
              ...(refinement ? [['bends', '弯曲带'] as const] : []),
            ] as const
          ).map(([key, label]) => (
            <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="body-tool views-body">
          {track && step === 17 && (
            <button
              aria-label="聚焦鹤喙"
              title="聚焦鹤喙"
              onClick={() => view.current?.focus(false, true)}
            >
              <Focus size={17} />
            </button>
          )}
          <button onClick={() => view.current?.focus(true)}>
            <Scan size={17} />
            剖开测线
          </button>
          <button aria-label="重置视角" title="重置视角" onClick={() => view.current?.focus(false)}>
            <RotateCcw size={17} />
          </button>
        </div>
        <div className="body-controls">
          {track && (
            <div className="shortcuts">
              <button onClick={() => seek(0)}>起点</button>
              {track.pivot !== spans && (
                <button onClick={() => seek(track.pivot)}>原试动终点</button>
              )}
              <button onClick={() => seek(spans)}>终点</button>
              <a href={'?mode=body&step=' + step}>对照短试动</a>
            </div>
          )}
          <small>
            {mode === 'bends'
              ? '青色 · 已细分的弯曲带，重置视角可退出跟随'
              : mode === 'paper'
                ? '拖动旋转 · 滚轮缩放 · 右键平移'
                : mode === 'surface'
                  ? '灰至红 · 表面最大主应变幅值 0 至 25% 及以上'
                  : '蓝至红 · 网格节点在本段的位移 0 至 ' + row.travel.toFixed(3) + ' mm'}
          </small>
          <div>
            <button
              aria-label={play ? '暂停' : track ? '播放厚纸轨迹' : '播放末端试动'}
              onClick={() => {
                if (t === 1) setT(0)
                setPlay(!play)
              }}
            >
              {play ? <Pause size={18} /> : <Play size={18} />}
            </button>
            {track ? (
              <button
                aria-label="上一帧"
                disabled={t === 0}
                onClick={() => seek(Math.ceil(index - 1e-8) - 1)}
              >
                <ChevronLeft size={17} />
              </button>
            ) : (
              <span>试动起点</span>
            )}
            <input
              aria-label={track ? '厚纸轨迹进度' : '末端试动进度'}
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
            {track ? (
              <>
                <button
                  aria-label="下一帧"
                  disabled={t === 1}
                  onClick={() => seek(Math.floor(index + 1e-8) + 1)}
                >
                  <ChevronRight size={17} />
                </button>
                <span>
                  {offset && Math.abs(index - Math.round(index)) > 1e-6
                    ? (index + 1).toFixed(3)
                    : Math.round(index) + 1}{' '}
                  / {track.count}
                </span>
              </>
            ) : (
              <span>步末</span>
            )}
          </div>
        </div>
      </div>
      <div className="body-readings" role="complementary" aria-label="实体检测结果">
        <h2>
          {step === 9 ? '花瓣折' : '内翻鹤喙'}{' '}
          <span>{track ? spans + ' 段连续轨迹' : '末端试动'}</span>
        </h2>
        {route ? (
          <>
            <p className="path-info">
              {step === 9
                ? '观察上层纸角沿弧线翻起，底层留在下方。'
                : '从已弯曲的颈尖开始内翻，省略预折与展开。夹角仍小于教程，材料变形超限。'}
            </p>
            {'fan' in row ? (
              <>
                {joint ? (
                  <JoinView
                    step={step}
                    index={index}
                    mid={mid}
                    locate={locate}
                    sharpest={sharpest}
                    peak={peak}
                  />
                ) : (
                  <>
                    <a
                      className="measure-toggle"
                      href={'?mode=round&step=' + step + '&joint=1&time=' + t}
                    >
                      查看接回整张纸的修正 →
                    </a>
                    <FanMotion step={step} index={index} seek={seek} locate={sharpest} />
                  </>
                )}
                {track && (
                  <FiberView
                    track={track}
                    p={sample.p}
                    locate={(id, k) => {
                      seek(k)
                      setMode('paper')
                      view.current?.gaugeView(id, motion.sample(k / spans).p)
                    }}
                  />
                )}
                {!joint && <HistoryView step={step} mid={mid} locate={locate} />}
                <TraceView report={row} motion={motion} step={step} locate={sharpest} peak={peak} />
              </>
            ) : (
              refinement && (
                <a className="measure-toggle" href={'?mode=round&step=' + step}>
                  查看急折修正
                </a>
              )
            )}
            {'beak' in row && row.beak && (
              <BeakMotion
                index={index}
                seek={seek}
                replay={(k) => {
                  setT(k / spans)
                  setMode('paper')
                  view.current?.focus(false, true)
                  setPlay(true)
                }}
              />
            )}
            {refinement ? (
              <Refinement
                step={step}
                data={refinement}
                index={index}
                seek={seek}
                motion={motion}
                p={sample.p}
                locate={(i) => {
                  setMode('bends')
                  view.current?.locate([i])
                }}
              />
            ) : (
              <p>
                <a href={'?mode=round&step=' + step}>查看局部弯曲实验与体积对比 →</a>
              </p>
            )}
            <div className="body-line">
              {step === 9 ? '纸角' : '喙尖'}距教程终点<b>{error.toFixed(2)} mm</b>
            </div>
            <div className="body-line">
              轨迹终点偏差<b>{route.errors.end.toFixed(2)} mm</b>
            </div>
            {step === 17 && (
              <div className="body-line">
                喙颈夹角 · 终点 / 教程
                <b>
                  {route.headings[2].relative.toFixed(1)}° / {route.headings[4].relative.toFixed(1)}
                  °
                </b>
              </div>
            )}
            <small>
              固定原纸坐标，独立求解本段。<b className="body-risk">材料变形超限</b>
            </small>
          </>
        ) : (
          <p>
            从步末沿前一帧方向试算。固定原纸坐标，节点最大位移 {row.travel.toFixed(3)}{' '}
            mm，尚未覆盖整步。<a href={'?mode=path&step=' + step}>查看长轨迹</a>
          </p>
        )}
        <h3>
          {ambiguous ? '测线相切，暂不计数' : '测线穿过 ' + cuts.length / 2 + ' 段纸体'}
          {track && step === 17 && (
            <button
              className="measure-toggle"
              onClick={() => {
                setRepeat(false)
                setOffset(false)
                setFixed(!fixed)
              }}
            >
              {fixed ? '切换跟随' : '切换固定'}
            </button>
          )}
        </h3>
        <svg
          viewBox={[-5.6 * scale, -extent, 11.2 * scale, 2 * extent].join(' ')}
          role="img"
          aria-label="厚纸实体在测线附近的等比例截面"
        >
          <path d={path} strokeWidth={0.023 * scale} fill="none" stroke="#282523" />
          <path
            d={'M0 ' + -extent + 'V' + extent}
            stroke="#de361b"
            strokeDasharray=".08 .06"
            strokeWidth={0.025 * scale}
          />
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
          测线上最小净距 <b>{gaps.length ? Math.min(...gaps).toFixed(4) + ' mm' : '—'}</b>
        </div>
        <small>
          {track && step === 17 ? (fixed ? '固定 · ' : '跟随 · ') : ''}X {x.toFixed(2)} · Y{' '}
          {y.toFixed(2)} mm　沿 −Z 量取
        </small>
        {'fan' in row && (
          <LayerOrder
            joint={joint}
            step={step}
            active={offset}
            index={index}
            select={(k) => {
              setFixed(false)
              setRepeat(false)
              setOffset(k !== null)
              if (k !== null) {
                seek(k)
                view.current?.focus(true)
              }
            }}
          />
        )}
        {joint && (
          <RegionOrder
            step={step}
            index={index}
            center={!offset && !fixed && !repeat}
            repeat={repeat}
            select={(v) => {
              setFixed(false)
              setOffset(false)
              setRepeat(v)
              seek(spans)
              view.current?.focus(true)
            }}
          />
        )}
        {route ? (
          <div className="body-line">
            层序抽查 {route.count} 帧
            <b>分组倒序 {fixed ? route.sample.fixedWrong : route.sample.wrong} 帧</b>
          </div>
        ) : (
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
        )}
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
            {r.inverted} / {(r.tetrahedra * spans).toLocaleString('en')}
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
          {wedge ? '四面体主伸长比' : '实体内部主伸长比'}{' '}
          <b className="body-risk">
            {bulk.min.toFixed(2)} – {bulk.max.toFixed(2)} 倍
          </b>
        </div>
        {route && (
          <>
            <button className="measure-toggle" onClick={peak}>
              定位四面体伸长峰值 · 第 {route.bulk.peakFrame + 1} 帧
            </button>
            {wedge && (
              <>
                <div className="body-line">
                  棱柱模型最大主伸长比<b className="body-risk">{wedge.peak.toFixed(2)} 倍</b>
                </div>
                <p>
                  对照算法直接连接纸张两面，不在棱柱内部划对角线。两种算法都显示变形过大。上方碰撞统计针对四面体模型。
                </p>
              </>
            )}
            {support && (
              <>
                <h3>其余三个纸角是否固定</h3>
                <div className="body-line">
                  最大位移<b className="body-risk">{Math.max(...support.travel).toFixed(2)} mm</b>
                </div>
                <p>
                  教程中这三个纸角应留在原处。按纸角间距变化推算，即使整张纸重新对齐，至少一个角也会偏离起点{' '}
                  {support.lower.toFixed(2)} mm 以上。当前轨迹允许滑移。
                </p>
              </>
            )}
            <h3>急折处的厚度误差</h3>
            <p>
              第 {route.crease.frame + 1} 帧的两片相邻纸面转过 {route.crease.angle.toFixed(1)}
              °。要同时保住两面的厚度投影，模型在这里至少要把厚度方向的线段拉到原来的{' '}
              <b className="body-risk">{route.crease.minimum.toFixed(2)} 倍</b>。
            </p>
            <button className="measure-toggle" onClick={sharpest}>
              跟随最急折痕 · 查看纸面变形
            </button>
            <StripView crease={route.crease} faces={motion.faces} u={sample.u} />
          </>
        )}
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
  const mode = new URLSearchParams(location.search).get('mode')
  const rounded = mode === 'round'
  const extended = mode === 'path' || rounded
  const row = report.find((r) => r.step === step)!
  const beak =
    rounded && step === 17 && new URLSearchParams(location.search).get('before') !== '1'
      ? corrected[0]
      : undefined
  const prior = new URLSearchParams(location.search).get('before')
  const joint = rounded && !prior && new URLSearchParams(location.search).get('joint') === '1'
  const edit =
    rounded && prior !== '1' && prior !== '2'
      ? (joint ? joined : fan).find((r) => r.step === step)
      : undefined
  const updated = edit ?? beak ?? rounds.find((r) => r.step === step)!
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
    ])
      .then(async ([data, end, delta, patch]) => {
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
          const ready = rounded ? refine(path, plan) : path
          setTrack(ready)
          setMotion(trajectory(ready))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [row, step, route, extended, rounded, updated, beak, edit, joint])
  return (
    <main className="body-lab">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a href="?mode=prefold">预折</a>
          {[9, 17].map((s) => (
            <a
              key={s}
              href={'?mode=' + mode + '&step=' + s + (joint ? '&joint=1' : '')}
              aria-current={s === step ? 'page' : undefined}
            >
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
        <Viewer
          joint={joint}
          motion={motion}
          step={step}
          row={extended ? route : row}
          track={track}
        />
      ) : (
        <p role="status">
          {error ? '无法核对实体数据，请使用本机地址或 HTTPS。' : '正在核对实体网格…'}
        </p>
      )}
    </main>
  )
}
