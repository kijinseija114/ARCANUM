import { afterEach, describe, expect, it, vi } from 'vitest'
import { chances, TICKS_PER_MINUTE, timeText, VillageClock, waitingTimes, weathers } from '../../src/field/calendar'

const midnight = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 60000
const clockAt = (minute: number, seed = 19816727) => new VillageClock(minute * TICKS_PER_MINUTE, seed)
const starts = [[3, 'spring'], [6, 'summer'], [9, 'autumn'], [12, 'winter']] as const

describe('village calendar and daylight', () => {
  it('rolls the clock through leap day and New Year at the last tick of the day', () => {
    for (const [year, month, date] of [[2024, 2, 29], [2025, 3, 1], [2026, 1, 1]]) {
      const clock = clockAt(midnight(year, month, date) - 1)
      clock.advance(TICKS_PER_MINUTE - 1)
      expect(timeText(clock.read().minute)).toBe('23:59')
      clock.advance(1)
      expect(clock.read()).toMatchObject({ year, month, date, minute: 0 })
      expect(timeText(clock.read().minute)).toBe('00:00')
    }
  })

  it('changes seasons at midnight and offers the next season at noon, including across December', () => {
    const clock = clockAt(midnight(2024, 12, 1))
    for (const [month, season] of starts) {
      const target = midnight(2025, month, 1)
      expect(waitingTimes(clock.read())).toMatchObject({ season: target + 720, nextSeason: season, month })
      clock.waitUntil(target - 1)
      expect(clock.read().season).not.toBe(season)
      clock.advance(TICKS_PER_MINUTE)
      expect(clock.read()).toMatchObject({ month, date: 1, minute: 0, season })
    }
  })

  it('waits until this morning or the next using the sunrise on the destination day', () => {
    const clock = clockAt(midnight(2024, 2, 29))
    for (const [month, date] of [[2, 29], [3, 1]]) {
      clock.waitUntil(waitingTimes(clock.read()).morning)
      const sky = clock.read()
      expect(sky).toMatchObject({ month, date, minute: sky.sunrise + 20 })
    }
  })

  it('raises the sun in the east, sets it in the west and gives summer more daylight', () => {
    const noon = [6, 12].map(month => {
      const day = midnight(2024, month, 21)
      const sky = clockAt(day + 720).read()
      const rise = clockAt(day + sky.sunrise).read().sun
      const set = clockAt(day + sky.sunset).read().sun
      expect(rise.x).toBeGreaterThan(0)
      expect(set.x).toBeLessThan(0)
      expect(rise.y).toBeCloseTo(0, 2)
      expect(set.y).toBeCloseTo(0, 2)
      expect(clockAt(day).read().sun.y).toBeLessThan(0)
      expect(sky.sun.y).toBeGreaterThan(0)
      expect(Math.hypot(sky.sun.x, sky.sun.y, sky.sun.z)).toBeCloseTo(1)
      return sky
    })
    const [summer, winter] = noon
    expect(summer.sunrise).toBeLessThan(winter.sunrise)
    expect(summer.sunset).toBeGreaterThan(winter.sunset)
    expect(summer.sun.y).toBeGreaterThan(winter.sun.y)
  })
})

describe('seasonal weather', () => {
  it('keeps the same forecast when stepping, advancing in chunks or skipping ahead', () => {
    const start = midnight(2024, 3, 1) - 120
    const walking = clockAt(start), jumping = clockAt(start), waiting = clockAt(start)
    for (let i = 1; i <= 24; i++) {
      const { next, nextSlot } = walking.read()
      expect(nextSlot).toBe(start + i * 120)
      for (let tick = 0; tick < 120 * TICKS_PER_MINUTE; tick++) walking.advance(1)
      jumping.advance(120 * TICKS_PER_MINUTE)
      waiting.waitUntil(nextSlot)
      expect(walking.read().weather).toBe(next)
      expect(jumping.read()).toEqual(walking.read())
      expect(waiting.read()).toEqual(walking.read())
    }
  })

  it('samples the seasonal weights across twelve years and only draws snow in winter', () => {
    for (const [month, season] of starts) {
      const counts = { clear: 0, cloudy: 0, rain: 0, fog: 0, snow: 0 }
      for (let year = 2024; year < 2036; year++) {
        const clock = clockAt(midnight(year, month, 1))
        for (let slot = 0; slot < 1000; slot++) {
          counts[clock.read().weather]++
          clock.advance(120 * TICKS_PER_MINUTE)
        }
      }
      expect(Object.values(chances[season]).reduce((a, b) => a + b)).toBe(100)
      for (const kind of weathers) expect(Math.abs(counts[kind] / 120 - chances[season][kind])).toBeLessThan(2)
      if (season === 'winter') expect(counts.snow).toBeGreaterThan(counts.rain)
      else expect(counts.snow).toBe(0)
    }
  })

  it('fades the last winter snow smoothly across the midnight change to spring', () => {
    const clock = clockAt(midnight(2024, 3, 1) - 5, 4)
    expect(clock.read()).toMatchObject({ season: 'winter', weather: 'snow', snow: 1 })
    clock.advance(5 * TICKS_PER_MINUTE - 1)
    const before = clock.read().snow
    clock.advance(1)
    expect(clock.read()).toMatchObject({ season: 'spring', snow: .5 })
    expect(clock.read().weather).not.toBe('snow')
    clock.advance(1)
    const after = clock.read().snow
    expect(before).toBeGreaterThan(.5)
    expect(after).toBeLessThan(.5)
    expect(before - after).toBeLessThan(.02)
    clock.advance(5 * TICKS_PER_MINUTE - 1)
    expect(clock.read().snow).toBe(0)
  })
})

describe('village clock storage', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('restores the exact tick and forecast seed after reloading', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
    const clock = clockAt(midnight(2024, 2, 29), 0xffffffff)
    clock.advance(17)
    clock.save()
    const restored = VillageClock.load()
    expect(restored.read()).toEqual(clock.read())
    clock.advance(1440 * TICKS_PER_MINUTE)
    restored.advance(1440 * TICKS_PER_MINUTE)
    expect(restored.read()).toEqual(clock.read())
  })

  it('starts on the local date before sunset with missing, invalid or restricted storage', () => {
    const denied = () => { throw new Error('storage blocked') }
    for (const data of [null, '[', '{}', '{"ticks":-1,"seed":0}', '{"ticks":0,"seed":4294967296}', denied]) {
      vi.stubGlobal('localStorage', { getItem: typeof data === 'function' ? data : () => data, setItem: denied })
      const clock = VillageClock.load(new Date(2026, 11, 13, 0, 1))
      const sky = clock.read()
      expect(sky).toMatchObject({ year: 2026, month: 12, date: 13, minute: sky.sunset - 30 })
      expect(() => clock.save()).not.toThrow()
    }
  })
})
