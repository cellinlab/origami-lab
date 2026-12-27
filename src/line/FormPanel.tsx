import { boot, contactRing, squeezeRange } from './sideSeal.ts'
import { open } from './preform.ts'
import { TakePanel } from './TakePanel.tsx'
import { Grip } from './Grip.tsx'
import { ArrowDownToLine } from 'lucide-react'
import {
  phases,
  formAt,
  formLast,
  liftAt,
  heldAt,
  clampAt,
  rodClear,
  detachAt,
  raisedAt,
  turnedAt,
  landedAt,
  withdrawAt,
  lockAt,
  splitAt,
  arriveAt,
  surveyAt,
  takeStart,
  takeEnd,
  rejoinAt,
  backSeal,
  backInsert,
  backExchange,
  backHold,
  crestAt,
  edgeStop,
  edgeSeal,
  edgeHome,
  edgeClear,
  sequence,
  followAt,
  reseatAt,
  backReturn,
  foldedAt,
  exchangeAt,
  releaseAt,
  sideLoad,
  turn,
} from './preform.ts'
import { type FormSheet, readSite, edgeX } from './preformSheet.ts'
import { datum } from './preformMap.ts'
import { travel } from './gather.ts'
export function FormPanel({
  time,
  fault,
  flex,
  setLoadN,
  clamp,
  setPreload,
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
  clamp: { need: number; pass: boolean; preload: number }
  setPreload: (n: number) => void
  fault?: string
  flex: { total: number; force: number }
  setLoadN: (load: number) => void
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
  if (time >= takeStart && time <= takeEnd + 1)
    return <TakePanel time={time} fault={fault} jump={jump} />
  const q = formAt(time, fault),
    a = sheet.skin(Math.floor(q.k)),
    b = sheet.skin(Math.ceil(q.k))
  const offset = edgeX(a) + (edgeX(b) - edgeX(a)) * (q.k % 1)
  const dr = (site: 'back' | 'tip' | 'lower') =>
    readSite(a, site)
      .lerp(readSite(b, site), q.k % 1)
      .sub(readSite(sheet.skin(0), site))
  const carrying = time >= withdrawAt && time <= rejoinAt + 1
  const pushing = time >= backHold && time <= followAt
  const picking = time >= landedAt && time < withdrawAt
  const flipping = time >= heldAt
  const relay = time >= liftAt
  const tucking = time > crestAt && time < edgeClear
  const contact = time < edgeSeal || time > edgeHome ? sequence[edgeSeal] : q
  const stops = tucking
    ? phases.filter((p) => p.at >= crestAt && p.at <= edgeClear)
    : carrying
      ? phases.filter(
          (p) => p.at >= withdrawAt && (p.at <= takeStart || p.at === takeEnd || p.at === formLast),
        )
      : picking
        ? phases.filter((p) => p.at >= landedAt && p.at <= withdrawAt)
        : flipping
          ? phases.filter(
              (p) =>
                p.at >= heldAt && (p.at <= landedAt || p.at === backHold || p.at >= withdrawAt),
            )
          : relay
            ? phases.filter((p) => p.at >= liftAt && p.at <= heldAt)
            : phases.filter((p) => p.at <= liftAt)
  const load = sideLoad(sidePressure)
  const lip =
    time >= 5 && time <= open + 7
      ? squeezeRange(contactRing('right', a, b, q.k % 1), q.sz)
      : undefined
  const numbers = tucking
    ? [
        ['单侧内收', sequence[edgeSeal].edgeX - contact.edgeX],
        ['纸边间距', contact.edgeX * 2],
        ['吸口倾角', contact.cupAngle],
      ]
    : carrying
      ? [
          ['托盘 X', q.cart],
          ['后梁退出', q.split],
          ['C 站杆端 Z', q.cz],
        ]
      : picking
        ? [
            ['纸角升高', q.tipRise],
            pushing ? ['纸面倾角', q.tilt] : ['前座下降', q.drop],
            ['球心 Z', q.ballZ],
          ]
        : flipping
          ? [
              ['转轴高度', q.axis],
              ['翻转角', (q.angle * 180) / Math.PI],
              ['双座距接纸位', q.receiver],
            ]
          : relay
            ? [
                ['球心 Y', q.ballY],
                ['球心 Z', q.ballZ],
                ['纸角升高', dr('tip').z],
              ]
            : q.step === 9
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
        <button
          onClick={() =>
            jump(
              tucking
                ? crestAt
                : carrying
                  ? withdrawAt
                  : pushing
                    ? backHold
                    : picking
                      ? landedAt
                      : flipping
                        ? heldAt
                        : relay
                          ? liftAt
                          : 0,
              true,
            )
          }
        >
          {tucking
            ? '重放双侧收边'
            : carrying
              ? '从接叉播放'
              : pushing
                ? '重放托杆推起'
                : picking
                  ? '从双座接纸播放'
                  : flipping
                    ? '从夹持播放'
                    : relay
                      ? '从试提播放'
                      : '从接纸播放'}
        </button>
        {carrying ? (
          <button onClick={() => jump(surveyAt)}>看 C 站探位</button>
        ) : picking ? (
          <button onClick={toggle}>{profile ? '回到斜视' : '半剖看交接'}</button>
        ) : flipping ? (
          <button onClick={() => jump(raisedAt + 0.5)}>看翻面中途</button>
        ) : (
          <button onClick={toggle}>
            {profile ? '回到斜视' : relay ? '半剖看交接' : '侧看上下层'}
          </button>
        )}
      </div>
      <div className="leaf-holds">
        {!relay && <span data-on={q.sides && load.pass}>两侧</span>}
        {carrying ? (
          <>
            <span data-on={q.front && q.landed}>双座</span>
            <span data-on={q.shoe === 1 && clamp.pass && fault !== '磁靴未锁定'}>托盘保持</span>
            <span data-on={q.split === 0 && fault !== '后梁未锁紧'}>后梁接合</span>
          </>
        ) : picking ? (
          <>
            <span data-on={q.grip}>侧夹</span>
            <span data-on={q.landed}>后座</span>
            {tucking ? (
              <span data-on={q.sides && load.pass}>左右侧吸</span>
            ) : (
              <span data-on={q.front}>前座</span>
            )}
            <span data-on={q.tip}>上吸头</span>
            <span data-on={q.rod}>托杆</span>
          </>
        ) : flipping ? (
          <>
            <span data-on={q.rod}>托杆</span>
            <span data-on={time < detachAt || fault === '下吸座未释放'}>下吸座</span>
            <span data-on={q.grip && time >= clampAt && fault !== '夹持不足'}>四对夹指</span>
            <span data-on={q.landed && time >= landedAt && fault !== '接纸失压'}>双座</span>
          </>
        ) : (
          <>
            <span data-on={(q.top || q.tip || fault === '上吸头未释放') && fault !== '上层失压'}>
              上吸头
            </span>
            {relay ? (
              <span data-on={q.rod && time >= exchangeAt && fault !== '托杆未承载'}>托杆</span>
            ) : (
              <span data-on={q.prop}>下托臂</span>
            )}
            <span data-on={vacuum >= limit && fault !== '底层失压'}>下吸座</span>
          </>
        )}
      </div>
      <div className="line-list">
        {stops.map(({ label, at }, i) => (
          <button
            key={label}
            aria-pressed={time <= at && time > (stops[i - 1]?.at ?? -1)}
            onClick={() => jump(at)}
          >
            {label}
          </button>
        ))}
        {!relay && <button onClick={() => jump(exchangeAt)}>托杆交接</button>}
        {tucking ? (
          <button onClick={() => jump(backHold)}>回到托杆</button>
        ) : picking ? (
          <button onClick={() => jump(raisedAt + 0.5)}>看翻面中途</button>
        ) : flipping ? (
          <button onClick={() => jump(exchangeAt)}>回到试提</button>
        ) : (
          relay && <button onClick={() => jump(0)}>回到接纸</button>
        )}
      </div>
      <dl>
        {numbers.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {Number(value).toFixed(2)}{' '}
              <small>
                {label === '翻转角' || label === '纸面倾角' || label === '吸口倾角' ? '°' : 'mm'}
              </small>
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
        {carrying ? (
          fault ? (
            '保持当前轴位，禁止进入下一动作。'
          ) : time < lockAt ? (
            '先抬高夹指，退回下吸座。前叉两只磁靴下降 1 mm，贴合托盘。'
          ) : time < splitAt ? (
            '托盘确认吸持，复核两路真空后才允许后梁脱开。'
          ) : time < arriveAt ? (
            '定位销已退出。两只吸座保持原来的纸角，随托盘移动 280 mm。'
          ) : time < takeStart ? (
            '推杆在前吸座正上方试探，止于 Z=128 mm，标称间隙至少 2.37 mm。试件尚未收窄。'
          ) : (
            '夹架保持试件。前叉空载返回，插合后梁后才松开磁靴。'
          )
        ) : picking ? (
          fault === '背面侧吸不足' || (tucking && !load.pass) ? (
            '两侧压差未达试算值。保持托杆、侧夹和后座，禁止继续收边。'
          ) : fault === '收边不同步' ? (
            '纸边未到预期位置。暂停进给，保留两侧吸附。'
          ) : fault === '背面侧吸未释放' ? (
            '等待两侧泄压，吸头暂不抬升。'
          ) : fault === '背面托杆未承载' ? (
            '上吸头继续吸住原页。托杆承载未确认，禁止泄压。'
          ) : fault === '前座残留负压' ? (
            '前座仍有吸力，禁止上吸头抽气。两侧和后座继续保持。'
          ) : fault === '纸页未随杆回落' ? (
            '托杆只能推。纸页没有回到接手位置，禁止上吸头进入。'
          ) : fault === '纸角偏离托杆' ? (
            '纸角位置异常。停止进给，保留侧夹和后座。'
          ) : fault === '回程未吸住' ? (
            '保持球头承载，禁止撤杆。'
          ) : fault === '接纸失压' ? (
            '双座未确认接纸，四对夹指继续保持。'
          ) : fault ? (
            '暂停后续动作，保留上一次确认的支撑。'
          ) : time < backSeal ? (
            '后夹指先退。上吸头接触纸面后，前座先泄压，避免两面同时抽气。'
          ) : time < backInsert ? (
            '前座降到下限位，给托杆让路。上吸头沿原纸上的同一圈材料点试提。'
          ) : time <= backExchange ? (
            '球头进入后再上抬 7 mm。确认托杆承载后，上吸头才释放。'
          ) : time < backHold ? (
            '等上吸头退出，托杆才可推起纸角。'
          ) : time <= crestAt ? (
            '球头沿纸背推起末端。接触面接近 60° 时停止，此时法向托力约一半朝上。白点处仍未形成花瓣折。'
          ) : time < edgeClear ? (
            time < edgeSeal ? (
              '托杆保持。吸头从纸外靠近，先贴合再分路确认吸附。'
            ) : time <= edgeStop ? (
              '两个红点间距从 83.43 缩至 81.33 mm。吸口倾角接近 45°，先停在这里。尚未折成花瓣。'
            ) : (
              '沿原路退回。确认纸边复位后，两侧才可泄压并抬离。'
            )
          ) : time <= followAt ? (
            '回落依赖纸页跟随托杆。此处按预设路径回放，真实回弹量待测。'
          ) : time < reseatAt ? (
            '上吸头再次接住纸角，退杆后沿原路放回。前座升起，等上吸头泄压再接回。'
          ) : time < withdrawAt ? (
            '双座重新保持，才允许松开两侧夹指。'
          ) : (
            '双座保持，托盘准备接叉。'
          )
        ) : fault === '托杆未承载' ? (
          '上吸头保持吸附。先检查球头高度和承载信号，不得泄压。'
        ) : flipping ? (
          fault === '夹持不足' ? (
            '保留托杆和下吸座支撑。四对夹指尚未确认承载，不得退杆。'
          ) : time <= clampAt ? (
            '两侧先从纸外伸入，夹住同一张纸的四处边缘。夹持不足时，托杆不得撤出。'
          ) : time <= rodClear ? (
            '夹持已确认，球头上抬 20 mm，再退出移载区域。'
          ) : time <= foldedAt ? (
            '下吸座泄压后抬高 40 mm，再沿预设纸形收折。纸层仍拱起，尚未压实。'
          ) : time <= turnedAt ? (
            '夹距锁定。绕纵轴转过半圈，开口仍朝向前端。下方可查看各角度的静态夹力试算。'
          ) : time < withdrawAt ? (
            '双座从后方伸入 196 mm。等两路吸附都确认，才可松开后两对夹指。'
          ) : (
            '空载回程。试件取走后，转架空载复位。'
          )
        ) : relay ? (
          time < exchangeAt ? (
            '球头先在纸角下方留出 5 mm，进入后再抬起。坐标原点位于主底板下表面中心。'
          ) : time <= releaseAt ? (
            '球头托住纸角后，上吸头先泄压再向上退出。可模拟承载不足，检查是否会提前释放。'
          ) : (
            '托杆从纸背推送。上吸头已退清，纸张仍有拱起。纸形按预设轨迹给出，实际受力待测。'
          )
        ) : q.step === 9 ? (
          '吸头随原纸上的同一组接触点试提。试提结束后可以直接播放托杆交接。'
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
      {flipping ? (
        carrying ? (
          <button className="bench-link" disabled={!!fault} onClick={() => jump(time, true)}>
            {time < takeStart ? '继续到 C 站取件准备' : '继续空叉回程'}
          </button>
        ) : time >= withdrawAt ? (
          <a className="bench-link" href="?mode=line&station=B&turn=1&reverse=1">
            独立试台 · 看背面试提 ↗
          </a>
        ) : (
          <button className="bench-link" disabled={!!fault} onClick={() => jump(time, true)}>
            {time < backHold
              ? '继续到背面托杆保持'
              : time < crestAt
                ? '推起到倾角限位'
                : time < edgeStop
                  ? '继续到双侧收边'
                  : '沿原路放回试件'}
          </button>
        )
      ) : relay ? (
        <button className="bench-link" onClick={() => jump(time, true)}>
          接着看{time < exchangeAt ? '托杆进入' : '纸角翻起'}
        </button>
      ) : (
        <button className="bench-link" onClick={() => jump(liftAt)}>
          看第 9 步试提终点
        </button>
      )}
      {carrying && (
        <div className="cell-load">
          <label>
            单只磁靴假设吸持力　<b>{clamp.preload.toFixed(1)} N</b>
            <input
              type="range"
              aria-label="单只磁靴假设吸持力"
              min="0"
              max="14"
              step="0.1"
              value={clamp.preload}
              onChange={(e) => setPreload(+e.target.value)}
            />
          </label>
          <p>
            {clamp.pass ? '通过侧翻与滑移初筛' : '低于试算线，接叉时暂停'}。假设 2.5 秒横移 280
            mm，每只磁靴至少需 {clamp.need.toFixed(2)} N。未计冲击和磁路气隙。
          </p>
        </div>
      )}
      {flipping && (
        <>
          <a className="line-download" href="./line/B10-installed.zip" download>
            <ArrowDownToLine size={18} />
            {carrying ? '前叉 STEP、配合试片 STL 和轴表' : '整机翻面架 STEP、导套和轴表'}
          </a>
          {q.paper && !carrying && (
            <Grip angle={q.angle} picking={picking} tilt={pushing ? q.tilt : undefined} />
          )}
        </>
      )}
      {((relay && time <= clampAt) || (picking && time <= backReturn)) && (
        <div className="cell-load">
          <label>
            托杆假设端载　<b>{flex.force.toFixed(2)} N</b>
            <input
              aria-label="托杆假设端载"
              type="range"
              min="0"
              max=".3"
              step=".01"
              value={flex.force}
              onChange={(e) => setLoadN(+e.target.value)}
            />
          </label>
          <p>
            {flex.total > 0.02 ? '超出 0.020 mm，暂停交接。' : ''}Ø12 套管和 50 mm
            细杆的末端挠度估计为 {flex.total.toFixed(4)} mm。含自重，未测实际折叠力。
          </p>
        </div>
      )}
      {((!relay && q.step !== 9) || tucking) && (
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
            {lip && (
              <>
                侧吸头下调 {boot.depth} mm，右唇压缩 {lip.min.toFixed(3)} 至 {lip.max.toFixed(3)}{' '}
                mm。<a href="?mode=line&auto=1&seal=1">看行程预检</a>
                <br />
              </>
            )}
            {load.pass ? '单头试算承载' : '低于试算线，单头承载'} {load.capacity.toFixed(2)}{' '}
            mN。假设每侧受力 {load.force} mN、摩擦系数 {load.mu}，压差需达 {load.need.toFixed(2)}{' '}
            kPa。实际折叠力未知。
          </p>
        </div>
      )}
      {time < detachAt && (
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
      )}
      <a className="line-download" href="./line/B07.zip" download>
        <ArrowDownToLine size={18} />
        预折与托杆 STEP、夹块 STL 和行程表
      </a>
    </>
  )
}
