import { useMemo } from 'react'
import { section } from './petalSection.ts'
import type { Petal } from './petal.ts'
import { gauge } from './prefold.ts'
import type { SquareState } from './square.ts'
import { contactReading, foldAtMarks, refoldKnot } from './relieve.ts'
import report from './relieve.json' with { type: 'json' }

type Props = {
  path: Petal
  frame: number
  state: SquareState
  go: (frame: number, play?: boolean) => void
  trace: boolean
  show: () => void
}

function Profile({ pair, label }: { pair: ReturnType<typeof contactReading>; label: string }) {
  const gap = pair.gap * 1000
  return (
    <div className="petal-profile">
      <span>{label}</span>
      <svg viewBox="0 0 200 24" aria-hidden="true">
        {pair.depths.map((depth, i) => {
          const half = -depth * gauge * 500
          const center = 100 + (i ? 1 : -1) * pair.mid * 500
          return (
            <rect
              key={i}
              x={center - half}
              y="1"
              width={2 * half}
              height="22"
              fill={i ? '#007574' : '#b9431c'}
              opacity=".8"
            />
          )
        })}
        {gap < 0 && <rect x={100 + gap / 2} width={-gap} height="24" fill="#261527" />}
      </svg>
      <b>
        {gap < 0 ? '重叠' : '间隙'} {Math.abs(gap).toFixed(2)} μm
      </b>
    </div>
  )
}

export function ReliefPanel({ path, frame, state, go, trace, show }: Props) {
  const contact = report.fork + 1
  const [failed, fixed] = useMemo(
    () => [contactReading(path.rejected!), contactReading(path.at(contact / path.count))],
    [path, contact],
  )
  const slice = useMemo(() => (frame >= report.fork ? section(path, frame) : null), [path, frame])
  const angles = foldAtMarks(state)
  const live = contactReading(state)
  const jump = (k: number, play = false) => {
    show()
    go(k, play)
  }
  return (
    <>
      <h3>颈侧两处折角</h3>
      <div className="body-line">
        第 {Number(frame.toFixed(1))} 帧
        <b>{angles.map((v) => v.angle.toFixed(1) + '°').join(' / ')}</b>
      </div>
      <p>白点标出以后折喙的两处位置。沿横向各走 3 mm，量两侧纸面法线的夹角。完全对折时为 180°。</p>
      <div className="corner-jumps">
        <button onClick={() => jump(report.fork)}>收边中</button>
        <button onClick={() => jump(refoldKnot)}>补折前</button>
        <button onClick={() => jump(refoldKnot, true)}>看补折</button>
        <button onClick={() => jump(path.count)}>止点</button>
      </div>
      <h3>两层纸的剖面</h3>
      {slice ? (
        <>
          <div className="body-line">
            中线处间隙<b>{(slice.gap * 1000).toFixed(2)} μm</b>
          </div>
          <svg
            className="petal-slice"
            viewBox="-2.6 -1.2 5.2 2.6"
            role="img"
            aria-label="黄框的中央剖面，两个纸背相对"
          >
            <path d="M0 -1.1V1.3" stroke="#82786e" strokeDasharray=".07 .06" strokeWidth=".018" />
            {slice.bands.map((band, i) => (
              <polygon
                key={i}
                points={band.map((p) => p.x + ',' + -p.z).join(' ')}
                fill={i ? '#007574' : '#b9431c'}
              />
            ))}
          </svg>
          <p>
            黄框宽 5 mm。图中沿框的中线剖开显示网格，横纵同尺度。第 400 至 479
            帧，框内两层始终纸背相对。
          </p>
        </>
      ) : (
        <p>从第 400 帧开始可查看纸背接近处的局部剖面。</p>
      )}
      <div className="corner-jumps">
        <button onClick={() => jump(report.fork, true)}>播放剖面</button>
        <button onClick={() => jump(contact)}>定位纸背</button>
        {!trace && <button onClick={show}>显示测点</button>}
      </div>
      <h3>第 {contact} 帧 · 纸背接触</h3>
      <Profile label="已舍弃" pair={failed} />
      <Profile label="修正后" pair={fixed} />
      <p>
        色条显示光滑纸面上两处纸厚的投影。黑点在原纸上相隔 {live.rest.toFixed(2)}{' '}
        mm。播放时只走修正后的路径。
      </p>
      <div className="body-line">
        当前黑点间距<b>{live.separation.toFixed(4)} mm</b>
      </div>
      <div className="corner-jumps">
        <a href="?mode=spine&wide=1">对照第 17 步</a>
      </div>
      <details className="corner-bound">
        <summary>怎样判断穿透和变形？</summary>
        <p>
          舍弃的方案里，两条厚度线在纸内相交。图中只量这一对点，整纸另做连续碰撞检查。第 17
          步只追踪同一对颈侧白点，模型尚未连通。
        </p>
        <p>
          全纸各处的格林应变按厚度和面积取均方根。旧路线折中位置为{' '}
          {(100 * report.strain.prior.volume).toFixed(3)}%，新路线止点为{' '}
          {(100 * report.strain.end.volume).toFixed(3)}%。平均值不能说明某道折痕能承受多大压力。
        </p>
      </details>
    </>
  )
}
