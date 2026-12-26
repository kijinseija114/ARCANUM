import type { Vec3, WorldFrame } from '../contracts'
import { commonsSites as sites } from './commons'

// Stable references to things the player can touch. A release spell addresses
// the support, even when its vessel has already moved down the slope.
export const stations = {
  ice: { title: '冰面', point: sites.ice, actions: [4, 6] },
  pot: { title: '油壶', point: sites.tray, actions: [2, 3] },
  gate: { title: '水闸', point: sites.gate, actions: [5, 11] },
  pipe: { title: '铜管', point: sites.left, actions: [0, 1, 10] },
  house: { title: '小屋', point: sites.door, actions: [8, 9, 7] },
}
export type Station = keyof typeof stations
export const stationOrder = Object.keys(stations) as Station[]

export function nearestStation(feet: Vec3): Station {
  const distance = (id: Station) => Math.hypot(stations[id].point.x - feet.x, stations[id].point.z - feet.z)
  return stationOrder.reduce((best, id) => distance(id) < distance(best) ? id : best)
}

export const kj = (joules: number) => (joules / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' kJ'
const grams = (kg = 0) => (1000 * kg).toFixed(1) + ' g'
const pressure = (pa: number) => (pa / 1000).toFixed(1) + ' kPa'
const degrees = (c: number) => c.toFixed(1) + ' °C'
const percent = (n: number) => (n * 100).toFixed(1) + '%'

export interface Observation {
  headline: string
  note: string
  readings: [string, string][]
}

// The bathhouse contains many air cells. A local flame and a shortage of
// oxygen matter even when conditions next to an open window look normal.
function insideHouse(p: Vec3) {
  return Math.abs(p.x - (sites.door.x + sites.window.x) / 2) <= 1.48 &&
    Math.abs(p.z - sites.wood.z) <= 1.28 && p.y >= 0 && p.y <= 2.4
}
function houseOpening(frame: WorldFrame, door: boolean) {
  const site = door ? sites.door : sites.window
  return frame.panels?.find(p => p.part === (door ? 'door' : 'window') &&
    Math.hypot(p.center.x - site.x, p.center.z - site.z) < .05)
}

function houseObservation(frame: WorldFrame): Observation {
  let volume = 0, pressureSum = 0, minOxygen = 1, maxTemp = -Infinity, fuel = 0
  let flame = false, sealed = true
  for (const c of frame.air ?? []) {
    if (!insideHouse(c.center)) continue
    const v = c.volumeM3 ?? 8 * c.half.x * c.half.y * c.half.z
    if (v <= 0) continue
    volume += v
    pressureSum += v * c.pressurePa
    minOxygen = Math.min(minOxygen, c.oxygen)
    maxTemp = Math.max(maxTemp, c.temperatureC)
    fuel += c.gasFuelJ ?? 0
    flame ||= (c.gasBurnJ ?? 0) > 0
    sealed &&= c.sealed
  }
  const wood = frame.bodies.some(b => b.material === 'Wood' && b.burning && insideHouse(b.position))
  const readings: Observation['readings'] = []
  for (const door of [true, false]) {
    const panel = houseOpening(frame, door)
    if (panel) readings.push([door ? '门' : '窗', panel.broken ? '破损' : panel.open ? '开' : '关'])
  }
  if (!volume) return { headline: '屋内情况不明', note: '暂时测不到屋内的空气。', readings }
  readings.push(['平均气压', pressure(pressureSum / volume)], ['最低氧气占比', percent(minOxygen)],
    ['最高气温', degrees(maxTemp)], ['烟气可释放的热量', kj(fuel)])
  const smoke = fuel >= 1
  const headline = flame ? '屋里的烟气着火了' : wood ? '炉里的柴烧起来了'
    : smoke ? sealed ? '屋里积了可燃烟气' : '屋里还有可燃烟气' : sealed ? '小屋密闭' : '空气可以进出'
  const note = flame ? '烟气燃烧会放热。看看屋里最热的地方和平均气压有没有变化。'
    : smoke ? sealed ? '开窗会带进新鲜空气。屋里还有热源的话，烟气可能复燃。'
      : '空气正在和烟气混合。留意屋里有没有足够热的地方。'
    : wood ? '柴火在消耗屋内的氧气。开窗后留意火苗的变化。'
    : sealed ? '加热后空气会膨胀。门窗都关着，气压就容易升高。'
    : '走到门口点燃柴捆。关上门窗后，留意火势。'
  return { headline, note, readings }
}

export function inspectCommons(frame: WorldFrame, id: Station): Observation | undefined {
  if (id === 'house') return houseObservation(frame)
  const [channel, head] = frame.basins ?? []
  const [pot, tube] = frame.vessels ?? []
  if (!channel || !head?.pipe || !pot || !tube) return
  const { pipe } = head
  const oil = channel.cells.reduce((s, c) => s + (c.oilKg ?? 0), 0)
  const burning = channel.cells.some(c => c.oilBurning)
  if (id === 'ice') {
    const solid = channel.cells.filter(c => !c.broken && c.iceM > .00001)
    const thin = solid.length ? 1000 * Math.min(...solid.map(c => c.iceM)) : 0
    const floes = channel.floes?.length ?? 0
    const holes = solid.length < channel.cells.length
    const breaks = channel.floeBreaks ?? 0
    const onIce = solid.some(c => c.oilBurning)
    const dropped = actionText(frame, 4, false).done
    return {
      headline: burning ? (onIce ? '油在冰上燃烧' : '浮油在水面燃烧') : !solid.length ? (floes ? '只剩浮冰' : '水面已经露出')
        : holes ? '冰面有缺口' : thin < 4 ? '冰面很薄' : '冰面连成一片',
      note: burning ? solid.length ? '火跟着浮油走。给水降温，看看能否保住冰层。' : '火跟着浮油走。等水温降下来，再试试能不能冻上。'
        : breaks && floes ? '有些碎冰又裂开了。' + (pipe.opening ? '看水流把它们带到哪里。' : '开闸看看碎冰怎么漂。')
        : holes || !solid.length ? '给水降温，看看缺口能不能重新冻上。'
        : '最薄处约 ' + thin.toFixed(1) + ' 毫米。' + (dropped ? '钢球已放下，留意冰面有没有裂纹。'
          : thin < 4 ? '放下钢球，冰可能会裂。' : '试试它能不能接住钢球。'),
      readings: [['整冰', solid.length + '/' + channel.cells.length + ' 格'], ['碎冰', floes + ' 块'], ['再裂', breaks + ' 次'],
        ['水面浮油', grams(oil)], ['水位', (channel.meanLevel * 1000).toFixed(1) + ' mm'], ['脚下荷载', (channel.footLoadN ?? 0).toFixed(1) + ' N']],
    }
  }
  if (id === 'pot') {
    const spilled = (pot.spilledOilKg ?? 0) > .000001
    const fire = frame.groundOil?.some(o => o.burning)
    const slope = frame.groundOil?.some(o => o.kg > .000001)
    const vapourFire = (pot.gasBurnJ ?? 0) > 0
    const inWater = oil > .000001
    return {
      headline: burning ? '火已蔓延到冰渠' : fire ? '坡上的油着了' : vapourFire ? '壶里的油气着了'
        : inWater ? '浮油流进了冰渠' : slope ? '坡上有一层油' : spilled ? '油已经洒出' : '油浮在水上',
      note: burning ? '切到冰面看看，火有没有把冰融开。'
        : inWater ? '看水面上那层油。改变水流，油也会跟着漂。'
        : fire || slope ? '看看坡上的油能不能流进冰渠。'
        : vapourFire ? '油蒸气遇热着火，会消耗壶里的氧气。'
        : spilled ? '读数里能查到洒出的油量。复原后，可以换一种倒法。'
        : '撤掉托板，油和水就会一起流下坡。先加热，油可能着火。',
      readings: [['壶里的油', grams(pot.oilKg)], ['洒出的油', grams(pot.spilledOilKg)], ['水面浮油', grams(oil)], ['流出的水', grams(pot.spilledKg)]],
    }
  }
  if (id === 'gate') {
    const opened = pipe.opening > 0
    const flowing = Math.abs(pipe.speed) > .01
    const surge = Math.abs(pipe.surgePa) > 100
    return {
      headline: opened ? flowing ? '温水正在流入' : '闸门开着' : surge ? '关闸后水压突变' : '闸门关着',
      note: opened ? flowing ? '水还在流。现在关闸，管里的水压可能会突然升高。' : '闸门开了，管里的水几乎没动。'
        : surge ? '水被突然拦住，压力波沿着管道传播。' : '开闸能把温水送进冰渠，也可能把冰融薄。',
      readings: [['闸门', opened ? '开' : '关'], ['已流出', pipe.drainedKg.toFixed(2) + ' kg'],
        ['管内流速', pipe.speed.toFixed(2) + ' m/s'], ['水锤压强', pressure(pipe.surgePa)], ['水面浮油', grams(oil)]],
    }
  }
  const pockets = tube.pockets ?? []
  const burned = tube.burnedOilKg ?? 0
  const split = pockets.length > 1
  const vapour = tube.fuelVaporKg ?? 0
  return {
    headline: (tube.gasBurnJ ?? 0) > 0 ? '管内油气在燃烧' : burned > 0 ? '油气已经烧过' : split ? '水把空气隔开了' : '两端的空气相通',
    note: burned > 0 ? (pipe.opening ? '水闸开着，去看看冰渠里的水流。' : '让水闸感应火焰，就能在油气燃烧时放水。')
      : !vapour ? '油气还没积起来。等一等，再试着点燃。' : split ? '加热左边的空气，膨胀的气体会推着水走。' : '水位改变时，两端的空气可能再次分开。',
    readings: [['气室', pockets.length + ' 个'], ...pockets.map((p, i): [string, string] =>
      ['第 ' + (i + 1) + ' 室', pressure(p.pressurePa) + ' · ' + degrees(p.temperatureC) + ' · 氧 ' + percent(p.oxygen)]),
      ['油气', grams(vapour)], ['已燃', (burned * 1e6).toFixed(1) + ' mg']],
  }
}

export function actionText(frame: WorldFrame, index: number, watching: boolean) {
  const fixed = ['推动水柱', '点燃油气', '直接倾倒', '加热再倒', '放下钢球', '', '加厚冰层', '点燃柴捆', '', '', '遇火开闸', '冰薄关闸']
  let label = fixed[index], done = ''
  if (index === 5) label = frame.basins?.[1]?.pipe?.opening ? '关上水闸' : '打开水闸'
  if (index === 8 || index === 9) {
    const door = index === 8
    const panel = houseOpening(frame, door)
    label = (panel?.open ? '关' : '开') + (door ? '门' : '窗')
    if (!panel) done = '未找到'
    else if (panel.broken) done = '已破损'
  }
  if (index === 2 || index === 3 || index === 4) {
    const site = index === 4 ? sites.drop : sites.tray
    const shelf = frame.panels?.find(p => p.part === 'window' && Math.hypot(p.center.x - site.x, p.center.z - site.z) < .035)
    if (shelf?.open || shelf?.broken) done = index === 4 ? '已落下' : '已撤托'
  }
  if (watching && (index === 10 || index === 11)) done = '感应中'
  return { label, done }
}
