import { expect, it } from 'vitest'
import { band, measureBuoy, standard, tank, trimSpell } from '../../src/app/buoy'
import { compile } from '../../src/compiler'

it('compiles the immersion-triggered brake', () => {
  const code = compile(trimSpell({ ...standard, brake: true }))
  expect(code.diagnostics).toEqual([])
  expect(code.ir).toBeDefined()
})

it('sinks an overloaded instrument and measures the displaced spherical volume', async () => {
  const run = await measureBuoy(standard)
  expect(run.frames).toHaveLength(tank.duration + 1)
  expect(run.frames[0].volume).toBe(0)
  expect(run.contact).toBeGreaterThan(0)
  expect(run.bottom).toBeGreaterThan(run.contact)
  expect(run.outcome).toBe('bottom')
  const wet = run.frames[run.peak]
  expect(wet.volume).toBeCloseTo(4 / 3 * Math.PI * tank.radius ** 3 * 1e6, 1)
  expect(wet.buoyancy).toBeCloseTo(.00981 * wet.volume, 3)
  expect(wet.water.reduce((kg, cell) => kg + cell.kg, 0)).toBeCloseTo(9, 4)
  expect(wet.coolest).toBeLessThan(20)
  expect(wet.warmest).toBeGreaterThan(20)
}, 30000)

it('brakes only after immersion, changing the water field and the calibration outcome', async () => {
  const trim = { ...standard, grams: 150 }
  const free = await measureBuoy(trim)
  const safe = await measureBuoy({ ...trim, brake: true })
  expect(free.brake).toBe(-1)
  expect(safe.brake).toBeGreaterThan(safe.contact)
  const before = safe.frames[safe.brake - 1]
  expect(before.volume).toBeGreaterThan(10)
  expect(before.buoyancy).toBeGreaterThan(0)
  expect(before.speed).toBeLessThan(0)
  expect(before.y).toBeCloseTo(free.frames[before.tick].y, 6)
  expect(safe.frames[safe.brake].speed).toBeGreaterThan(free.frames[safe.brake].speed)
  expect(safe.mana).toBeGreaterThan(free.mana)
  expect(safe.frames[safe.peak].volume).toBeLessThan(free.frames[free.peak].volume)
  const moved = safe.frames[free.peak].water.some((p, i) =>
    Math.abs(p.position.y - free.frames[free.peak].water[i].position.y) > .0001)
  expect(moved).toBe(true)
  expect(safe.mean).toBeGreaterThanOrEqual(band.lower)
  expect(safe.mean).toBeLessThanOrEqual(band.upper)
  expect(safe.speed).toBeLessThanOrEqual(band.speed)
  expect(safe.outcome).toBe('passed')
}, 30000)

it('cancels while the water is settling', async () => {
  const controller = new AbortController()
  const pending = measureBuoy(standard, controller.signal, () => controller.abort())
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})
