import { rodHome, fixture as f } from './probe.ts'
import { tipOnly, edgeSteps, seatDepth } from './edgeCup.ts'
import curl from './curl.json' with { type: 'json' }
import back from './back.json' with { type: 'json' }
import input from './preform.json' with { type: 'json' }
import d from './dimensions.json' with { type: 'json' }
import type { Part, XYZ } from './machine.ts'

// B07 / B08. Machine mm, global Z. The upper head is the existing
// B09 slide. Its rigid stem ends 8 mm above the nominal tool origin.
// Absolute heights. The receiver translates on a separate rear guide.
export const station = {
  home: 202,
  clear: 224,
  close: 80,
  gather: 120,
  turn: 186,
  land: 124,
  dock: 196,
}
// C12 shuttles in from the open front of station C. The sheet stays
// clamped for inspection until the automatic C13 branch takes over.
export const cradle = { stroke: 250, clearance: 46, toolY: 105 }
export const rest = {
  takeY: -cradle.stroke,
  takeZ: 0,
  takeOut: 1,
  takeGap: 1,
  takeHold: false,
  cart: 0,
  tongue: 0,
  shoe: 0,
  split: 0,
  cy: 0,
  cz: d.deck + d.park,
  axis: station.home,
  angle: 0,
  spread: 1,
  outside: 1,
  receiver: station.dock,
  sheetZ: station.close,
  jawK: 0,
  rearOpen: 0,
  rearOut: 0,
  drop: 0,
  reverseK: 0,
  curlK: 0,
  tilt: 0,
  edgeX: 0,
  cupAngle: 0,
  tipRise: 0,

  ...rodHome,
  sx: 40,
  sy: 92,
  sz: 138,
  py: 181,
  pz: 62.5,
  y: 0,
  z: d.park + d.deck,
}
const patch = (i: number) => {
  const [sx, sy, sz, y, z, pz] = input.drive[i]
  return { sx, sy, sz: sz - seatDepth, y, z, pz, py: 35.3 }
}
export const { turn, peak } = input
export const open = 2 * peak,
  trialKnot = open + f.liftEnd - f.first,
  lastKnot = open + f.stop - f.first
export const railMin = 16
const side = patch(0),
  tip = patch(peak + 1)
type Pose = typeof rest & {
  k: number
  sides: boolean
  top: boolean
  prop: boolean
  tip: boolean
  rod: boolean
  grip: boolean
  lower: boolean
  front: boolean
  landed: boolean
  paper: boolean
}
export type Form = Pose & { action: string; gate: string; step: number }
export const sequence: Form[] = [],
  phases: { label: string; at: number }[] = []
let q: Pose = {
  ...rest,
  k: 0,
  sides: false,
  top: false,
  prop: false,
  tip: false,
  rod: false,
  grip: false,
  lower: true,
  landed: false,
  front: false,
  paper: true,
}
let step = 7
function emit(action: string, change: Partial<Pose> = {}, gate = '') {
  q = { ...q, ...change }
  sequence.push({ ...q, action, gate, step })
}
const mark = (label: string) => phases.push({ label, at: sequence.length - 1 })
emit('复核下吸座保持', {}, '底层失压')
mark('接纸')
emit('纸拱下方送入托臂', { py: side.py })
emit('两侧吸头和上吸头移到位', { sx: side.sx, sy: side.sy, y: side.y })
emit('上吸头与下托臂贴合', { z: side.z, pz: side.pz })
emit('固定顶部两面', { top: true, prop: true }, '顶部接触不稳')
emit('两侧吸头落到正面', { sz: side.sz })
emit('两侧独立建立吸附', { sides: true }, '一侧未吸住')
mark('两侧吸附')
const gates: Record<number, string> = {
  [turn]: '背页被带起',
  [peak]: '顶角超程',
  [open - turn]: '顶部未复位',
  [open]: '开口方向不符',
}
for (let k = 1; k <= open; k++) {
  const j = Math.min(k, open - k)
  step = k <= turn ? 7 : 8
  const action =
    k <= 34
      ? '只收正面两侧'
      : k <= turn
        ? '沿加长横轨继续内收'
        : k <= peak
          ? '上吸下托，弯起顶角'
          : k <= open - turn
            ? '放回顶角'
            : '左右斜边复展'
  emit(action, { k, ...patch(j) }, gates[k])
  if (k === 34) mark('原侧折位置')
  if (k === turn) mark('侧折止点')
  if (k === peak) mark('顶折止点')
}
export const sideAt = turn + 6,
  topAt = peak + 6
emit('放开两侧和顶部，下吸座保持', { top: false, sides: false, prop: false }, '底层未保持')
emit('上方吸头升起，下托臂下降', { z: rest.z, sz: rest.sz, pz: rest.pz })
emit('两侧退到纸外', { sy: rest.sy, sx: rest.sx })
emit('托臂退回，复核纸层', { py: rest.py }, '托臂未退净')
step = 9
mark('复展到位')
emit('上吸头移到开口端', { y: tip.y })
emit('接触正面最上层', { z: tip.z })
emit('上下吸附分路保持', { tip: true }, '上层失压')
export const sealAt = sequence.length - 1

const follow = (k: number) => {
  const [ballY, ballZ, y, z] = input.drive[peak + 1 + k - open]
  return { ballY, ballZ, y, z }
}
for (let k = open + 1; k <= trialKnot; k++) {
  const { y, z } = k === trialKnot ? follow(k) : patch(k - open + peak + 1)
  emit('试提正面单层', { k, y, z }, k === trialKnot ? '下层跟起' : '')
}
export const liftAt = sequence.length - 1
mark('试提终点')
const seat = follow(trialKnot)
emit('前排已退出，托杆移至开口前方', { ballY: f.parkY }, '前排未退清')
emit('球头调至层间高度', { ballZ: seat.ballZ - 5 })
emit('从前方送入托杆', { ballY: seat.ballY })
export const insertAt = sequence.length - 1
mark('送入托杆')
emit('向上托住纸背，保留上吸头', { ballZ: seat.ballZ, rod: true }, '托杆未承载')
export const exchangeAt = sequence.length - 1
mark('双重支撑')
emit('上吸头泄压', { tip: false }, '上吸头未释放')
emit('吸头垂直退让', { z: rest.z }, '吸头未退清')
export const releaseAt = sequence.length - 1
mark('吸头退清')
for (let k = trialKnot + 1; k <= lastKnot; k++) {
  const i = k - open + f.first
  emit(
    i <= 270 ? '托杆抬起纸角' : '托杆送向背面',
    { k, ...follow(k) },
    k === lastKnot ? '夹指通道受阻' : '',
  )
  if (i === 270) mark('翻过竖直位')
}
export const heldAt = sequence.length - 1
mark('送到背面')
emit('翻面架下降，夹指在纸外张开', { axis: station.close }, '转架未对准')
emit('前后四对夹指伸入', { outside: 0 })
emit('夹住纸边，托杆仍保持', { spread: 0, grip: true }, '夹持不足')
export const clampAt = sequence.length - 1
mark('四点夹持')
emit('四对夹指接手，向上脱开球头', { rod: false, ballZ: q.ballZ + 20 })
emit('向前抽出托杆', { ballY: f.parkY })
emit('球头降低到停放高度', { ballZ: rodHome.ballZ })
emit('托杆退出移载区', { ballY: rodHome.ballY }, '托杆未退清')
export const rodClear = sequence.length - 1
mark('退杆回位')
emit('上吸头避开翻面区', { y: -95 }, '上吸头未退清')
emit('下吸座泄压，四对夹指保持', { lower: false }, '下吸座未释放')
export const detachAt = sequence.length - 1
emit('抬离下吸座', { axis: station.gather, sheetZ: station.gather })
export const gatherAtB = sequence.length - 1
for (let i = 1; i <= 126; i++)
  emit('四对夹指跟随纸边收折', { k: lastKnot + i, jawK: i }, i === 126 ? '夹指滑移' : '')
export const foldedAt = sequence.length - 1
mark('收折到位')
step = 10
emit('抬升转架，锁定夹距', { axis: station.turn, sheetZ: station.turn }, '升程不足')
export const raisedAt = sequence.length - 1
mark('翻面准备')
emit('带纸翻转 180°', { angle: Math.PI }, '翻面偏位')
export const turnedAt = sequence.length - 1
mark('翻面到位')
emit('从后方送入双吸座', { receiver: 0 }, '双座未到位')
emit(
  '转架下降，前后座分别吸附',
  { axis: station.land, sheetZ: station.land, landed: true, front: true },
  '接纸失压',
)
export const landedAt = sequence.length - 1
mark('双座接纸')
emit('后座托住翼尖，后两对夹指张开', { rearOpen: 1 })
emit('后夹指撤出，两侧继续夹持', { rearOut: 1 }, '后夹指未退清')
export const wingsOut = sequence.length - 1
mark('只留侧夹')
export const frontStroke = 10
function liftBack(reverseK: number) {
  const [y, dz, tipRise] = back.knots[reverseK]
  return { y, z: station.land + dz, reverseK, tipRise }
}
const lastBack = back.knots.length - 1
const contact = liftBack(0),
  up = liftBack(lastBack)
const ballZ = station.land + back.ball[1]
emit('上吸头对准背面纸角', { y: contact.y })
emit('上吸头贴合，保持常压', { z: contact.z })
emit('前座泄压，两侧和后座保持', { front: false }, '前座残留负压')
emit('上吸头建立吸附', { tip: true }, '背面未吸住')
export const backSeal = sequence.length - 1
emit('前座沿导套下降 10 mm', { drop: frontStroke }, '前座未退清')
export const clearedAt = sequence.length - 1
mark('前座退让')
for (let i = 1; i <= lastBack; i++)
  emit('试提背面单页', liftBack(i), i === lastBack ? '背页跟起' : '')
export const backLift = sequence.length - 1
mark('背面试提')
emit('托杆移到纸外', { ballY: f.parkY })
emit('球头升到入纸高度', { ballZ: ballZ - 7 })
emit('送入背面纸角下方', { ballY: back.ball[0] }, '进杆受阻')
export const backInsert = sequence.length - 1
mark('背面进杆')
emit('球头抬升 7 mm，复核承载', { ballZ, rod: true }, '背面托杆未承载')
export const backExchange = sequence.length - 1
mark('背面接力')
emit('上吸头泄压，保留托杆', { tip: false }, '背面上吸头未释放')
emit('上吸头退出纸面', { z: rest.z })
emit('上吸头退出转架', { y: -95, tilt: curl.knots[0][3] }, '上吸头未退清')
export const backHold = sequence.length - 1
mark('托杆保持')
// Contact is unilateral. Return requires the leaf to follow the retreating
// ball. Verify the return before bringing the vacuum head back in.
const limit = tipOnly
function roll(curlK: number, returning: boolean) {
  const [ballY, dz, tipRise, tilt] = curl.knots[curlK]
  emit(
    returning ? '托杆退回，检查纸页跟随' : '托杆沿背面推起纸角',
    { ballY, ballZ: station.land + dz, tipRise, tilt, curlK },
    curlK === limit ? '纸角偏离托杆' : curlK === 0 ? '纸页未随杆回落' : '',
  )
}
for (let i = 1; i <= limit; i++) roll(i, false)
export const crestAt = sequence.length - 1
mark('背面推起')
// Reuse the existing two B07 slides. Approach with the vacuum off and
// the slides above the flap, then move the two lips and ball together.
function edgePosition(k: number) {
  const [sx, sy, dz, edgeX, cupAngle] = curl.edges[k]
  return { sx, sy, sz: station.land + dz, edgeX, cupAngle }
}
const startEdge = edgePosition(0)
emit('两侧吸头抬升到跨越位', { sz: 153, edgeX: startEdge.edgeX, cupAngle: startEdge.cupAngle })
emit('侧吸头外移至纸外', { sx: 51 })
emit('沿纸外前移', { sy: startEdge.sy })
emit('双头对准背面两侧', { sx: startEdge.sx }, '侧吸头偏位')
emit('贴合背面两侧，保持常压', startEdge)
emit('分路确认背面两侧吸附', { sides: true }, '背面侧吸不足')
export const edgeSeal = sequence.length - 1
mark('背面侧吸')
function tuck(k: number) {
  const curlK = tipOnly + k
  const [ballY, dz, tipRise, tilt] = curl.knots[curlK]
  return { ...edgePosition(k), ballY, ballZ: station.land + dz, tipRise, tilt, curlK }
}
for (let i = 1; i <= edgeSteps; i++)
  emit('两侧向内提，球头随动', tuck(i), i === edgeSteps ? '收边不同步' : '')
export const edgeStop = sequence.length - 1
mark('双侧收边')
for (let i = edgeSteps - 1; i >= 0; i--)
  emit('保持双侧吸附，退回接触位', tuck(i), i === 0 ? '纸边未复位' : '')
export const edgeHome = sequence.length - 1
emit('双侧泄压，保留托杆和侧夹', { sides: false }, '背面侧吸未释放')
emit('双头垂直升起', { sz: 153 })
emit('双头退到纸外', { sx: 51 })
emit('沿纸外返回后侧', { sy: rest.sy })
emit('收回双侧滑台', { sx: rest.sx })
emit('双侧吸头停放', { sz: rest.sz, edgeX: 0, cupAngle: 0 }, '侧吸头未退清')
export const edgeClear = sequence.length - 1
mark('侧吸退清')
for (let i = limit - 1; i >= 0; i--) roll(i, true)
export const followAt = sequence.length - 1
mark('回落复核')
// Reacquire the *same* material and confirm each handoff before moving.
emit('上吸头返回试提位', { y: up.y, tilt: 0 })
emit('重新贴合背面纸角', { z: up.z })
emit('确认上吸头接手', { tip: true }, '回程未吸住')
export const backReturn = sequence.length - 1
emit('托杆降低 7 mm', { rod: false, ballZ: ballZ - 7 })
emit('球头移到纸外', { ballY: f.parkY })
emit('托杆降到停放高度', { ballZ: rodHome.ballZ })
emit('托杆退至原点', { ballY: rodHome.ballY }, '托杆未退清')
for (let i = lastBack - 1; i >= 0; i--) emit('沿试提路径放回原页', liftBack(i))
emit('前座复位，保持常压', { drop: 0 }, '前座未复位')
emit('上吸头泄压，等待确认', { tip: false }, '回程上吸头未释放')
emit('前座重新吸附', { front: true }, '前座未接住')
export const reseatAt = sequence.length - 1
mark('前座接回')
emit('上吸头垂直退出', { z: rest.z })
emit('上吸头移到转架外', { y: -95 })
emit('双座保持，松开两侧夹指', { grip: false, spread: 1 })
emit('两侧夹指向外撤出', { outside: 1 }, '夹指未退清')
export const withdrawAt = sequence.length - 1
mark('夹指退清')
// B11. Split the receiving fork at Y=80. Handoff happens under its
// steel spine, keeping both suction seats and the very same material grid.
export const retract = 42
export const surveyZ = 128
emit('夹指保持张开，空架升至让行位', { axis: station.clear }, '转架未让行')
emit('上吸头回到停车位', { y: rest.y }, '吸头未停车')
emit('底部吸座退到托盘外', { tongue: 1 }, '底座未退清')
emit('前后两只磁靴吸合托盘', { shoe: 1 }, '磁靴未锁定')
export const lockAt = sequence.length - 1
mark('托盘接叉')
emit('复核双路真空与托盘接管', {}, '移载真空不足')
emit('后梁解锁，沿导向退出 42 mm', { split: retract }, '后梁未脱开')
export const splitAt = sequence.length - 1
mark('后梁分离')
emit('两座保持，托盘带纸移至 C 站', { cart: d.pitch }, 'C 站未到位')
export const arriveAt = sequence.length - 1
mark('带纸到 C')
emit('C 站推杆对准前吸座', { cy: -32 }, '推杆偏位')
emit('沿前吸座轴线试探上层净空', { cz: surveyZ }, '纸拱超高')
export const surveyAt = sequence.length - 1
mark('纸面探位')
emit('C 站推杆升起', { cz: rest.cz }, '推杆未升起')
emit('推杆退往纸后，保持双座', { cy: cradle.toolY }, '推杆未让行')
export const takeStart = sequence.length - 1
mark('取件准备')
emit('取件架沿双轨进入 C 站', { takeY: 0 }, '取件架未到位')
emit('四对夹指张开伸入纸边', { takeOut: 0 }, '夹指未对准')
export const takeReady = sequence.length - 1
mark('四点对准')
emit('合拢夹指，双座继续吸持', { takeGap: 0 }, '取件夹距异常')
emit('确认四点夹持承载', { takeHold: true }, '取件未确认')
export const unloadAt = sequence.length - 1
mark('夹指接手')
emit(
  '前后两座泄压，夹指承载',
  { landed: false, front: false, rearOpen: 0, rearOut: 0, paper: false },
  '双座未释放',
)
emit('取件架抬升，越过前吸座', { takeZ: cradle.clearance }, '取件升程不足')
export const takeLift = sequence.length - 1
mark('抬离双座')
emit('夹住原纸移至前方待检位', { takeY: -cradle.stroke }, '取件区仍占用')
export const takeEnd = sequence.length - 1
mark('带纸移出')
emit('推杆复位，确认前叉退路', { cy: 0 }, '推杆未停车')
emit('空托盘带前叉返回 B 站', { cart: 0 }, '前叉未归位')
emit('插合后梁并锁紧', { split: 0 }, '后梁未锁紧')
export const rejoinAt = sequence.length - 1
emit('收回磁靴，后梁接回前叉', { shoe: 0 }, '磁靴未松开')
emit('上吸头避开回转区', { y: -95 }, '上吸头未退出')
emit('空架降至回转位', { axis: station.turn })
emit('接纸座退出', { receiver: station.dock })
emit('空夹指收回转动范围', { outside: 0 })
emit('锁紧空夹指', { spread: 0 })
emit('空架回转', { angle: 0 })
emit('空架升至停车位', { axis: station.home })
emit('复位夹指导轨', { jawK: 0 })
emit('张开空夹指', { spread: 1 })
emit('夹指回到纸外', { outside: 1 })
emit('上吸头复位，结束带纸试验', { y: rest.y }, '复位未确认')
mark('空架复位')
export const formLast = sequence.length - 1
export function formAt(t: number, failure?: string): Form {
  if (!(t >= 0 && t <= formLast)) throw RangeError('preform time')
  const a = sequence[Math.floor(t)],
    b = sequence[Math.ceil(t)]
  const out = {
    ...b,
    takeHold: a.takeHold && b.takeHold,
    sides: a.sides && b.sides,
    front: a.front && b.front,
    tip: a.tip && b.tip,
    rod: a.rod && b.rod,
    grip: a.grip && b.grip,
    landed: a.landed && b.landed,
  }
  for (const key of [
    'takeY',
    'takeZ',
    'takeGap',
    'takeOut',
    'cart',
    'tongue',
    'shoe',
    'split',
    'cy',
    'cz',
    'rearOut',
    'rearOpen',
    'drop',
    'reverseK',
    'curlK',
    'tilt',
    'edgeX',
    'cupAngle',
    'tipRise',
    'axis',
    'angle',
    'spread',
    'outside',
    'receiver',
    'sheetZ',
    'jawK',
    'ballY',
    'ballZ',
    'sx',
    'sy',
    'sz',
    'py',
    'pz',
    'y',
    'z',
    'k',
  ] as const)
    out[key] = a[key] + (b[key] - a[key]) * (t % 1)
  // At a failed transition, use the last acknowledged holding signals
  // for both the dashboard and the equipment colours. Geometry remains
  // at the attempted position, with no claim about passive springback.
  if (failure && Number.isInteger(t) && t >= landedAt && t <= takeEnd && b.gate === failure) {
    const prev = sequence[t - 1]
    for (const key of ['tip', 'rod', 'front', 'landed', 'grip', 'sides', 'takeHold'] as const)
      out[key] = prev[key]
  }
  return out
}
export function formRig(q: Form) {
  const parts: Part[] = []
  function add(
    g: string,
    n: string,
    center: XYZ,
    size: XYZ,
    paint: string,
    shape: Part['shape'] = 'box',
  ) {
    parts.push({ id: 'B07-' + g + '-' + n, group: g, size, center, paint, shape })
  }
  add('support', 'extension', [0, 212, 8], [88, 74, 16], 'slate')
  for (const sign of [-1, 1]) {
    const g = sign > 0 ? 'R' : 'L',
      z = q.sz + 26
    add(g, 'foot', [sign * 70, 154, 21], [24, 26, 10], 'teal')
    add(g, 'post', [sign * 74, 154, 108], [12, 18, 164], 'ivory')
    add(g, 'bearing', [sign * 63, 154, z], [10, 22, 20], 'charcoal')
    add(g, 'arm', [sign * 52, q.sy + 104, z], [12, 200, 8], 'steel')
    add(g, 'rail', [(sign * (58 + railMin)) / 2, q.sy, z], [58 - railMin, 8, 8], 'teal')
    add(g, 'block', [sign * q.sx, q.sy, z - 8], [10, 8, 8], 'orange')
    add(g, 'tube', [sign * q.sx, q.sy, q.sz + 10], [3, 3, 8], 'steel', 'round')
    add('jack', 'post' + g, [sign * 19, 218, 50], [12, 26, 68], 'ivory')
    add('jack', 'shoe' + g, [sign * 9.5, 218, q.pz - 5], [7, 22, 10], 'teal')
  }
  add('jack', 'rod', [0, q.py + 104, q.pz - 5], [12, 220, 4], 'steel')
  return parts
}

// Force in mN, bore in mm, differential pressure in kPa. Worst direction
// of a single resultant in the Coulomb model, without a peel moment.
export function sideLoad(pressure = 12, force = 5, mu = 0.3, bore = 1.5) {
  if (
    ![pressure, force, mu, bore].every(Number.isFinite) ||
    pressure < 0 ||
    force < 0 ||
    mu <= 0 ||
    bore <= 0 ||
    bore > 2.7
  )
    throw RangeError('side load')
  const area = Math.PI * (bore / 2) ** 2,
    ratio = Math.hypot(1, 1 / mu)
  const need = (force * ratio) / area,
    capacity = (area * pressure) / ratio
  return { force, mu, bore, pressure, need, capacity, pass: pressure >= need }
}
