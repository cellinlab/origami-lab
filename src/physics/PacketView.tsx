import { useState } from 'react'
import type { Step } from './body.ts'
import { gauge } from './prefold.ts'
import { footprint, packet, packetGap } from './packet.ts'
import './packet.css'

const degrees = (a: number) => ((a * 180) / Math.PI).toFixed(1) + '°'

// Draw actual skins, with points at both tangencies. Clip long straight
// tails on the petal, but never truncate the available bending region.
function Cut({ section, count }: { section: ReturnType<typeof packet>; count: number }) {
  const h = section.thickness / 2
  const bounds: number[][] = []
  const curves = Array.from({ length: count }, (_, i) => {
    const { at, w } = section.layer(i)
    const lo = Math.max(-section.minus, -6.4),
      hi = Math.min(section.plus, 6.4)
    const b0 = Math.max(lo, -w),
      b1 = Math.min(hi, w)
    const stations = [lo, ...Array.from({ length: 97 }, (_, j) => b0 + (b1 - b0) * (j / 96)), hi]
    const point = (b: number, z: number) => {
      const { x, y } = at(Math.max(lo, Math.min(hi, b)), z)
      bounds.push([x, -y])
      return x + ',' + -y
    }
    return {
      d:
        'M' +
        stations.map((b) => point(b, h)).join('L') +
        'L' +
        stations
          .reverse()
          .map((b) => point(b, -h))
          .join('L') +
        'Z',
      mark: at(0),
    }
  })
  const box = [0, 1].map((j) => {
    const arr = bounds.map((p) => p[j])
    return [Math.min(...arr), Math.max(...arr)]
  })
  const width = Math.max(6, box[0][1] - box[0][0] + 0.95, (box[1][1] - box[1][0] + 0.95) * 1.8)
  const left = (box[0][0] + box[0][1] - width) / 2
  const top = (box[1][0] + box[1][1] - width / 1.8) / 2
  return (
    <svg
      viewBox={[left, top, width, width / 1.8].join(' ')}
      role="img"
      aria-label={count + ' 层自由纸带的截面，最外层两端相差 ' + degrees(section.turn)}
    >
      {curves.map(({ d, mark }, i) => (
        <g key={i}>
          <path d={d} fill={i === count - 1 ? '#b14529' : i % 2 ? '#759e96' : '#175d59'} />
          <circle cx={mark.x} cy={-mark.y} r={0.35 * section.thickness} fill="white" />
        </g>
      ))}
    </svg>
  )
}

export function PacketView({ step }: { step: Step }) {
  const neck = step === 17
  const [d, setD] = useState(gauge)
  const chart = footprint(step, d)
  const preset = neck ? chart.best : chart.length / 2
  const [a, setA] = useState(preset)
  const [angle, setAngle] = useState(Math.PI)
  const section = packet(step, a, angle, d)
  const { limit, minus, plus, turn, fits } = section
  return (
    <details
      className="comparison packet"
      open={new URLSearchParams(location.search).get('packet') === '1'}
    >
      <summary>{neck ? '单条截线能放下八层半圆吗？' : '花瓣折的横痕够宽吗？'}</summary>
      <p>
        {neck ? '从直颈开始，垂直预折线截取八层。' : '只取横痕右半边抬起的一层。'}
        这里把纸边放开，单独检查弯曲空间。下方滑块只改变截面。
      </p>
      <a href={'?mode=wrap&step=' + step}>
        {neck ? '查看保留七道折边的三维预折' : '查看整块前页的三维提角'}
      </a>
      <Cut section={section} count={chart.plies} />
      <div className="body-line">
        两端转角 / 目标
        <b className={!fits ? 'body-risk' : ''}>
          {degrees(turn)} / {degrees(angle)}
        </b>
      </div>
      <small>
        {neck
          ? '棕色是最外层，白点标原折线。层间留 ' + packetGap + ' mm。'
          : '白点标原折线，长直边只显示靠近折痕的部分。'}
        截面按相同比例绘制。
      </small>
      <label>
        试折角度
        <input
          type="range"
          aria-label="截面试折角度"
          min={0}
          max={Math.PI}
          value={angle}
          step="any"
          onChange={(e) => setAngle(e.currentTarget.valueAsNumber)}
        />
        <b>{degrees(angle)}</b>
      </label>
      <label>
        沿折线
        <input
          type="range"
          aria-label="沿折线量取截面"
          min={0}
          max={chart.length}
          step="any"
          value={a}
          onChange={(e) => setA(e.currentTarget.valueAsNumber)}
        />
        <b>{a.toFixed(2)} mm</b>
      </label>
      <label>
        试算纸厚
        <input
          type="range"
          aria-label="局部试算纸厚"
          min=".030"
          max=".120"
          step=".001"
          value={d}
          onChange={(e) => setD(e.currentTarget.valueAsNumber)}
        />
        <b>{d.toFixed(3)} mm</b>
      </label>
      <div className="body-line">
        <button onClick={() => setAngle(limit)}>刚好放下圆弧</button>
        <button onClick={() => setAngle(Math.PI)}>试折 180°</button>
        <button
          onClick={() => {
            setA(preset)
            setD(gauge)
            setAngle(Math.PI)
          }}
        >
          复位
        </button>
      </div>
      <div className="body-line">
        折线两侧可用长度
        <b>
          {minus.toFixed(2)} / {plus.toFixed(2)} mm
        </b>
      </div>
      <div className="body-line">
        外层两侧各需<b>{(section.needed / 2).toFixed(2)} mm</b>
      </div>
      <p>
        {fits ? '这处能容纳指定圆弧。' : '这条截线装不下完整圆弧，其他位置的纸仍可继续弯折。'}
        {neck && chart.needed > chart.maxChord && (
          <>
            {' '}
            即使层间不留间隙，完整半圈仍需 {chart.needed.toFixed(2)} mm，超过最长截线{' '}
            {chart.maxChord.toFixed(2)} mm。
          </>
        )}
      </p>
      <small>
        假设中面不伸长，两侧伸缩不超过 2%。
        {neck ? '八层可相对滑动，尚未接回颈部折边。' : '尚未接回左右折角及底层。'}整纸仍按 {gauge}{' '}
        mm 检查。
      </small>
    </details>
  )
}
