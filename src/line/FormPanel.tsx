import { ArrowDownToLine } from 'lucide-react'
import { phases, formAt, formLast, liftAt, sideLoad, turn } from './preform.ts'
import { type FormSheet, readSite, edgeX } from './preformSheet.ts'
import { datum } from './preformMap.ts'
import { travel } from './gather.ts'
export function FormPanel({
  time,
  sheet,
  jump,
  profile,
  toggle,
  sidePressure,
  adjustSide,
  vacuum,
  change,
  limit,
}: {
  time: number
  sheet: FormSheet
  jump: (t: number, play?: boolean) => void
  profile: boolean
  toggle: () => void
  sidePressure: number
  adjustSide: (p: number) => void
  vacuum: number
  change: (t: number) => void
  limit: number
}) {
  const q = formAt(time),
    a = sheet.skin(Math.floor(q.k)),
    b = sheet.skin(Math.ceil(q.k))
  const offset = edgeX(a) + (edgeX(b) - edgeX(a)) * (q.k % 1)
  const dr = (site: 'back' | 'tip' | 'lower') =>
    readSite(a, site)
      .lerp(readSite(b, site), q.k % 1)
      .sub(readSite(sheet.skin(0), site))
  const load = sideLoad(sidePressure)
  const numbers =
    q.step === 9
      ? [
          ['上层升高', dr('tip').z],
          ['底层移动', dr('lower').length()],
          ['下吸座 Z', datum - travel.datum + travel.lowerSeat],
        ]
      : [
          ['纸边距中线', Math.abs(offset)],
          ['背面移动', dr('back').length()],
          ['托臂高度', q.pz],
        ]
  return (
    <>
      <div className="leaf-run">
        <button onClick={() => jump(0, true)}>从接纸播放</button>
        <button onClick={toggle}>{profile ? '回到斜视' : '侧看上下层'}</button>
      </div>
      <div className="leaf-holds">
        <span data-on={q.sides && load.pass}>两侧</span>
        <span data-on={q.top || q.tip}>上吸头</span>
        <span data-on={q.prop}>下托臂</span>
        <span data-on={vacuum >= limit}>下吸座</span>
      </div>
      <div className="line-list">
        {phases.map(({ label, at }, i) => (
          <button
            key={label}
            aria-pressed={time <= at && time > (phases[i - 1]?.at ?? -1)}
            onClick={() => jump(at)}
          >
            {label}
          </button>
        ))}
      </div>
      <dl>
        {numbers.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {Number(value).toFixed(2)} <small>mm</small>
            </dd>
          </div>
        ))}
      </dl>
      <input
        style={{ width: '100%' }}
        aria-label="中站试折进度"
        type="range"
        min="0"
        max={formLast}
        step=".01"
        value={time}
        onChange={(e) => jump(+e.target.value)}
      />
      <p>
        {q.step === 9 ? (
          '吸头随原纸上的同一组接触点试提。停在试提终点，可以切换到托杆接力试台。'
        ) : q.step === 7 ? (
          <>
            红点标出两边中点，白点是中线。加长横轨并移动吸点后，单侧偏差从{' '}
            {Math.abs(edgeX(sheet.skin(34))).toFixed(2)} 降到{' '}
            {Math.abs(edgeX(sheet.skin(turn))).toFixed(2)} mm，尚未合拢。
          </>
        ) : (
          '下托臂和上吸头分别支撑两面。顶角已弯起，横折痕尚未压实。'
        )}
      </p>
      {time === liftAt ? (
        <a className="bench-link" href="?mode=line&station=B&fromPre=1">
          接着看托杆进入 ↗
        </a>
      ) : (
        <button className="bench-link" onClick={() => jump(liftAt)}>
          看第 9 步试提终点
        </button>
      )}
      {q.step !== 9 && (
        <div className="cell-load">
          <label>
            侧吸头假设压差　<b>{sidePressure.toFixed(1)} kPa</b>
            <input
              aria-label="侧吸头假设压差"
              type="range"
              step="0.1"
              min="0"
              max="25"
              value={sidePressure}
              onChange={(e) => adjustSide(+e.target.value)}
            />
          </label>
          <p>
            {load.pass ? '单头试算承载' : '低于试算线，单头承载'} {load.capacity.toFixed(2)}{' '}
            mN。假设每侧受力 {load.force} mN、摩擦系数 {load.mu}，压差需达 {load.need.toFixed(2)}{' '}
            kPa。实际折叠力未知。
          </p>
        </div>
      )}
      <div className="cell-load">
        <label>
          下吸座假设压差　<b>{vacuum.toFixed(1)} kPa</b>
          <input
            aria-label="下吸座假设压差"
            type="range"
            min="0"
            max="15"
            step="0.1"
            value={vacuum}
            onChange={(e) => change(+e.target.value)}
          />
        </label>
        <p>沿用接纸时的自重筛查线 {limit.toFixed(2)} kPa。未计折叠力和吸头漏气。</p>
      </div>
      <a className="line-download" href="./line/B07.zip" download>
        <ArrowDownToLine size={18} />
        侧折与顶折 STEP、夹块 STL 与行程表
      </a>
    </>
  )
}
