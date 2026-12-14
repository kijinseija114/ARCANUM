import { DirectionalLight, FogExp2, Group } from 'three'
import { expect, it } from 'vitest'
import { TICKS_PER_MINUTE, VillageClock } from '../../src/field/calendar'
import { createDaylight } from '../../src/field/village/daylight'

const skyAt = (hour: number) => new VillageClock(Date.UTC(2026, 5, 21, hour, 30) / 60000 * TICKS_PER_MINUTE, 1).read()

it('shares the sun direction, weakens shadows under clouds and lights the lanterns at night', () => {
  const parent = new Group(), fog = new FogExp2(0x9184c4)
  const { light, update } = createDaylight(parent, fog)
  const key = parent.children.find(child => child instanceof DirectionalLight)!
  const noon = { ...skyAt(12), cloud: 0, rain: 0, fog: 0, snow: 0 }
  update(noon, 0)
  expect(key).toBeInstanceOf(DirectionalLight)
  expect(key.position.distanceTo(light.uSun.value)).toBeLessThan(1e-6)
  const density = fog.density, beam = light.uDirect.value, intensity = key.intensity
  const lamps = light.uLamp.value, tint = light.uAmbient.value.clone()
  update({ ...noon, fog: 1, cloud: .65 }, 0)
  expect(light.uDirect.value).toBeLessThan(beam)
  expect(key.intensity).toBeLessThan(intensity)
  expect(fog.density).toBeGreaterThan(density)
  update(skyAt(0), 0)
  expect(light.uLamp.value).toBeGreaterThan(lamps)
  expect(light.uDirect.value).toBe(0)
  expect(light.uAmbient.value.r).toBeLessThan(tint.r)
})

it('returns to the current weather and time when the spell eclipse ends', () => {
  const fog = new FogExp2(0x9184c4)
  const { light, update } = createDaylight(new Group(), fog)
  const noon = skyAt(12)
  update(noon, 0)
  const tint = light.uAmbient.value.clone(), haze = fog.color.clone()
  update(noon, 1)
  expect(light.uEclipse.value).toBe(1)
  expect(light.uDirect.value).toBe(0)
  expect(light.uAmbient.value.r).toBeLessThan(tint.r)
  update(noon, 0)
  expect(light.uAmbient.value).toEqual(tint)
  expect(fog.color).toEqual(haze)
})
