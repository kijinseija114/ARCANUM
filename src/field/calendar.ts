import { vec3 } from '../contracts/values'

// One day takes 12 minutes of active play at the field's 60 Hz step.
// UTC day numbers keep calendar arithmetic independent of clock changes and DST.
export const TICKS_PER_MINUTE = 30
const DAY = 1440
const DAY_MS = 86400000
const SLOT = 120
const SAVE_KEY = 'arcanum.village.clock.v1'

export const seasons = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' }
export const weatherNames = { clear: '晴', cloudy: '多云', rain: '雨', fog: '雾', snow: '雪' }
export type Season = keyof typeof seasons
export type Weather = keyof typeof weatherNames
export const weathers = Object.keys(weatherNames) as Weather[]
export type WeatherOdds = Record<Season, Record<Weather, number>>
// Horizontal air velocity in m/s. Preserve the characteristic speeds,
// but let the wind turn as the weather front passes. +Z points south.
const winds: Record<Weather, [number, number]> = {
  clear: [.55, .18], cloudy: [-.35, -1.08], fog: [.02, -.08], rain: [1.52, .47], snow: [-.36, .13],
}

export function windText({x,z}:{x:number;z:number}) {
  const speed=Math.hypot(x,z)
  if(speed<.01)return '静风'
  const east=x>=0?'东':'西',south=z>=0?'南':'北'
  const angle=Math.round(Math.atan2(Math.abs(z),Math.abs(x))*180/Math.PI)
  const direction=angle===0?east:angle===90?south:angle===45?east+south:
    angle<45?east+'偏'+south+' '+angle+'°':south+'偏'+east+' '+(90-angle)+'°'
  return '风吹向'+direction+' · '+speed.toFixed(2)+' m/s'
}
export const chances: WeatherOdds = {
  spring: { clear: 30, cloudy: 24, rain: 34, fog: 12, snow: 0 },
  summer: { clear: 52, cloudy: 20, rain: 25, fog: 3, snow: 0 },
  autumn: { clear: 41, cloudy: 23, rain: 14, fog: 22, snow: 0 },
  winter: { clear: 24, cloudy: 24, rain: 6, fog: 10, snow: 36 },
}

function seasonOf(month: number): Season {
  if (month < 3 || month === 12) return 'winter'
  if (month < 6) return 'spring'
  return month < 9 ? 'summer' : 'autumn'
}

// Mix the absolute slot with the village seed. Visiting a future slot directly,
// reaching it by walking and reloading a save all give the same forecast.
function weatherAt(slot: number, seed: number, climate: WeatherOdds): Weather {
  const month = new Date(Math.floor(slot * SLOT / DAY) * DAY_MS).getUTCMonth() + 1
  const weights = climate[seasonOf(month)]
  let x = slot ^ seed
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
  let roll = ((x ^ (x >>> 16)) >>> 0) / 4294967296 * 100
  for (const kind of weathers) {
    roll -= weights[kind]
    if (roll < 0) return kind
  }
  return 'clear'
}

// A stylised northern latitude. The same declination drives the almanac,
// the disc in the sky and the light direction on the ground (east is +X).
const latitude = 37 * Math.PI / 180
function calendarDay(day: number) {
  const date = new Date(day * DAY_MS)
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + 1
  const equinox = Date.UTC(year, 2, 20) / DAY_MS
  const tilt = .409 * Math.sin((day - equinox) * Math.PI * 2 / 365.25)
  const half = Math.round(Math.acos(-Math.tan(latitude) * Math.tan(tilt)) * 720 / Math.PI)
  return { day, year, month, date: date.getUTCDate(), season: seasonOf(month), tilt,
    sunrise: 720 - half, sunset: 720 + half }
}

export function timeText(minute: number) {
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return two(minute / 60 % 24) + ':' + two(minute % 60)
}

export type Sky = ReturnType<VillageClock['read']>
export class VillageClock {
  // Travelling changes the local odds, never the date or the forecast seed.
  climate = chances

  constructor(private ticks: number, private readonly seed: number) {}

  static load(now = new Date()) {
    try {
      const { ticks, seed } = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}')
      if (Number.isSafeInteger(ticks) && ticks >= 0 && ticks < Date.UTC(10000, 0, 1) / DAY_MS * DAY * TICKS_PER_MINUTE &&
          Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff) return new VillageClock(ticks, seed)
    } catch { /* New journey or unavailable storage. */ }
    const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS
    const start = day * DAY + calendarDay(day).sunset - 30
    return new VillageClock(start * TICKS_PER_MINUTE, Math.floor(Math.random() * 4294967296))
  }

  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ticks: this.ticks, seed: this.seed })) }
    catch { /* Keep the clock running in memory when storage is restricted. */ }
  }

  advance(steps: number) { this.ticks += steps }

  waitUntil(absoluteMinute: number) {
    if (Number.isSafeInteger(absoluteMinute) && absoluteMinute * TICKS_PER_MINUTE > this.ticks) {
      this.ticks = absoluteMinute * TICKS_PER_MINUTE
    }
  }

  read(climate = this.climate) {
    const total = this.ticks / TICKS_PER_MINUTE, minute = total % DAY
    const date = calendarDay(Math.floor(total / DAY))
    const angle = (minute - 720) * Math.PI / 720
    const across = Math.cos(date.tilt) * Math.cos(angle), north = Math.sin(date.tilt)
    const sun = {
      x: -Math.cos(date.tilt) * Math.sin(angle),
      y: Math.cos(latitude) * across + Math.sin(latitude) * north,
      z: Math.sin(latitude) * across - Math.cos(latitude) * north,
    }
    const slot = Math.floor(total / SLOT)
    const weather = weatherAt(slot, this.seed, climate), next = weatherAt(slot + 1, this.seed, climate)
    // Cross-fade for five game minutes on each side of a weather change.
    const age = total % SLOT
    const from = age < 5 ? weatherAt(slot - 1, this.seed, climate) : weather
    const to = age > SLOT - 5 ? next : weather
    const t = age < 5 ? (age + 5) / 10 : Math.max(0, (age - SLOT + 5) / 10)
    const blend = t * t * (3 - 2 * t)
    const intensity = (kind: Weather) => Number(from === kind) * (1 - blend) + Number(to === kind) * blend
    const rain = intensity('rain'), snow = intensity('snow'), fog = intensity('fog')
    const cloud = intensity('cloudy') * .59 + rain * .94 + snow * .83 + fog * .65
    const [ax, az] = winds[from], [bx, bz] = winds[to]
    const wind = vec3(ax + (bx - ax) * blend, 0, az + (bz - az) * blend)
    return { ...date, minute, sun, weather, odds: climate[date.season], next, nextSlot: (slot + 1) * SLOT, rain, snow, fog, cloud, wind }
  }
}

export function waitingTimes(sky: Sky) {
  const { day, year, month, minute } = sky
  const tomorrow = calendarDay(day + 1)
  const season = calendarDay(Date.UTC(year, (Math.floor(month / 3) + 1) * 3 - 1, 1) / DAY_MS)
  const nextTime = (at: number, next = at) => at > minute ? day * DAY + at : (day + 1) * DAY + next
  return {
    morning: nextTime(sky.sunrise + 20, tomorrow.sunrise + 20),
    noon: nextTime(720),
    evening: nextTime(sky.sunset - 20, tomorrow.sunset - 20),
    night: nextTime(1320),
    season: season.day * DAY + 720, nextSeason: season.season, month: season.month,
  }
}
