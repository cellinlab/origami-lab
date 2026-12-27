import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import {
  registration,
  bestHeight,
  minimum,
  stripPoint,
  h0,
  h1,
  halfWidth,
  axialMismatch,
  bestAxis,
  stripBounds,
} from './registration.ts'
import { beak } from './pleatProbe.ts'
import './body.css'
import './petal.css'
import './roll.css'
import './register.css'

const scale = 10.2
type Point = { x: number; y: number }
const px = ({ y }: Point) => 270 + scale * y
const py = ({ x }: Point) => 39 + scale * x
const at = (i: number, r: number) => ({
  x: r * Math.cos(((i - 4) * Math.PI) / 16),
  y: r * Math.sin(((i - 4) * Math.PI) / 16),
})
function arc(r: number) {
  const a = at(0, r),
    b = at(8, r)
  return `M${px(a)},${py(a)} A${r * scale} ${r * scale} 0 0 0 ${px(b)} ${py(b)}`
}
const ends = [registration(h0), registration(h1)]
const trial = stripBounds()
function Chart({ h, mode }: { h: number; mode: number }) {
  const { points, r, floor } = registration(h)
  return (
    <svg viewBox="0 0 540 415" role="img" aria-label="从尖端展开的八个原纸分区与材料位置">
      <path d={arc(32) + ' L270 39 Z'} fill="#fff" />
      <path d={arc(32)} stroke="#ccc7ba" strokeDasharray="4 6" fill="none" />
      {Array.from({ length: 9 }, (_, i) => {
        const q = at(i, 32),
          a = at(i + 0.5, 34.6)
        return (
          <g key={i}>
            <line
              x1="270"
              y1="39"
              x2={px(q)}
              y2={py(q)}
              stroke={i === 4 ? '#746d5b' : '#d5d0c6'}
              strokeWidth={i === 0 || i === 8 ? 2 : 1}
            />
            {i < 8 && (
              <text x={px(a)} y={py(a)} fontSize="15" textAnchor="middle" fill="#6c675c">
                {i + 1}
              </text>
            )}
          </g>
        )
      })}
      <text x="270" y="23" textAnchor="middle" fontSize="15" fill="#696359">
        原纸尖端
      </text>
      <circle cx="270" cy="39" r="3" fill="#514d46" />
      <path d={arc(floor)} stroke="#734d95" strokeWidth="1.5" strokeDasharray="5 5" fill="none" />
      {mode !== 1 && <path d={arc(r)} stroke="#bc4026" strokeWidth="1" opacity=".65" fill="none" />}
      {points.map(({ ideal: a, shifted: b }, i) => {
        const l = ends[0].points[i].ideal,
          t = ends[1].points[i].ideal
        const p = stripPoint(i, h0),
          q = stripPoint(i, h1)
        return (
          <g key={i}>
            {mode === 2 && (
              <line
                stroke="#9b9386"
                strokeDasharray="3 3"
                x1={px(a)}
                y1={py(a)}
                x2={px(b)}
                y2={py(b)}
              />
            )}
            {mode !== 0 && (
              <>
                <line
                  x1={px(p)}
                  x2={px(q)}
                  y1={py(p)}
                  y2={py(q)}
                  stroke="#176765"
                  strokeWidth={2 * halfWidth * scale}
                />
                <circle
                  cx={px(b)}
                  cy={py(b)}
                  r="5"
                  fill="#176765"
                  stroke="white"
                  strokeWidth="1.5"
                />
              </>
            )}
            {mode !== 1 && (
              <>
                <line
                  x1={px(l)}
                  x2={px(t)}
                  y1={py(l)}
                  y2={py(t)}
                  stroke="#bc4026"
                  strokeWidth="1.7"
                />
                <circle
                  cx={px(a)}
                  cy={py(a)}
                  r="4.6"
                  fill="white"
                  stroke="#bc4026"
                  strokeWidth="2.1"
                />
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}
export function RegisterView() {
  const [h, set] = useState(2),
    [mode, select] = useState(2)
  const s = registration(h)
  return (
    <main className="body-lab petal roll register">
      <header>
        <h1>
          <img src="./crane.svg" alt="" />
          折纸实验室
        </h1>
        <nav>
          <a aria-current="page" href="?mode=register">
            原纸
          </a>
          <a href="?mode=guide">收窄</a>
          <a href="?mode=kami&step=17&pose=open">折喙</a>
        </nav>
        <a className="mode" href="?step=16">
          <ArrowLeft size={16} />
          返回教程
        </a>
      </header>
      <div className="body-workspace">
        <section className="body-stage">
          <div className="body-tool modes">
            {['教程原位', '错开取点', '叠加'].map((title, i) => (
              <button key={i} aria-pressed={mode === i} onClick={() => select(i)}>
                {title}
              </button>
            ))}
          </div>
          <div className="reg-drawing">
            <Chart h={h} mode={mode} />
          </div>
          <div className="body-controls">
            <div className="reg-legend">
              {mode !== 1 && <span>教程原位</span>}
              {mode !== 0 && <span className="alternate">错开取点</span>}
              <span className="radius">最远点半径下界</span>
            </div>
            <div>
              <label htmlFor="register-height">沿折喙线</label>
              <input
                id="register-height"
                type="range"
                min={h0}
                max={h1}
                step="any"
                value={h}
                onChange={(e) => set(+e.target.value)}
                aria-valuetext={h.toFixed(2) + ' mm'}
              />
              <span>{h.toFixed(2)} mm</span>
            </div>
          </div>
        </section>
        <div className="body-readings" role="complementary">
          <h2>折喙要用到哪块纸？</h2>
          <p>
            拖动测线，看同一处的八层分别来自哪里。图中按原纸角度编号。取 72 μm 恒厚纸，允许伸缩 2%。
          </p>
          <div className="region-buttons">
            {[
              [h0, '近中缝'],
              [bestHeight, '间距最大'],
              [2, '2 mm'],
              [h1, '近外缘'],
            ].map(([v, label]) => (
              <button key={v} aria-pressed={h === v} onClick={() => set(+v)}>
                {label}
              </button>
            ))}
          </div>
          <h3>能沿用教程的八个点吗？</h3>
          <div className="body-line">
            <span>相邻点的最小间距</span>
            <b>{s.shortest.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            <span>纸面翻转 180° 至少需要</span>
            <b>{minimum.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            <span>最近一对最多能转</span>
            <b>{s.turn.toFixed(1)}°</b>
          </div>
          <div className="body-note">
            <b>原位无法叠成八层平片</b>
            <p>
              即使选「间距最大」，最近的一对也只相隔 {(2 * bestHeight).toFixed(2)}{' '}
              mm。换成斜折痕仍受这个限制。
            </p>
          </div>
          <h3>允许换用同分区的其他点</h3>
          <div className="body-line">
            <span>教程取点半径</span>
            <b>{s.r.toFixed(2)} mm</b>
          </div>
          <div className="body-line">
            <span>最远点至少要取到</span>
            <b>{s.floor.toFixed(2)} mm</b>
          </div>
          <p>
            保持尖端投影对齐，仍要叠成平片时，至少一个点要到紫虚线或更远处。喙根距尖端{' '}
            {beak.toFixed(2)} mm。
          </p>
          <h3>错开取点能折吗？</h3>
          <p>
            绿色窄带仍在同一张纸上。相邻带间距超过{' '}
            {(Math.floor(trial.opposite * 100) / 100).toFixed(2)}{' '}
            mm。让两条带方向一致时，沿折轴仍错开 {axialMismatch(0).toFixed(2)}{' '}
            mm。即使调整轴向平摊误差，至少一端还差约 {bestAxis().minimax.toFixed(3)} mm。
          </p>
          <p>图中是原纸取点试算。两种取法都没有通过折喙检查。真实纸张的压密与回弹尚未测量。</p>
          <a className="check-3d" href="?mode=guide">
            查看三维纸层与剖面 →
          </a>
        </div>
      </div>
    </main>
  )
}
