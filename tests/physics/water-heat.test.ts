import RAPIER from '@dimforge/rapier3d-compat'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { vec3, type EntityHandle, type WaterCell, type WorldEffect, type WorldFrame } from '../../src/contracts'
import { createFieldWorld, type FieldWorld } from '../../src/world'
import { spawn, type Body } from '../../src/world/arena'
import { Atmosphere } from '../../src/world/atmosphere'
import { emptyMatter, thermalStep } from '../../src/world/thermal'
import { liquidHeat } from '../../src/world/water-heat'

const still = vec3(0, 0, 0)
const id = (id: number): EntityHandle => ({ kind: 'Entity', generation: 1, id })
const worlds: FieldWorld[] = [], physics: RAPIER.World[] = []
beforeAll(async () => { await RAPIER.init() })
afterEach(() => {
  for (const w of worlds.splice(0)) w.dispose()
  for (const w of physics.splice(0)) w.free()
})

const initial = liquidHeat(.25, 20)
async function field() {
  const w = await createFieldWorld({
    props: [{ role: 'test', shape: 'Ice', position: vec3(0, 2, 0), heatJ: initial }], obstacles: [],
  })
  worlds.push(w)
  const origin = vec3(0, 2, 2)
  const host = w.openCast({ id: 1, origin, aim: still, caster: () => origin, ground: true })
  return { w, host, first: w.step() }
}

function balance(f: WorldFrame) {
  const stats = f.matter!, cells = f.water!
  const left = cells.reduce((m,p) => m + p.kg, 0)
  const heat = cells.reduce((q,p) => q + p.heatJ!, 0)
  expect(left + stats.evaporatedKg).toBeCloseTo(.25, 10)
  expect(left).toBeCloseTo(f.bodies[0].massKg!, 10)
  expect(heat).toBeCloseTo(f.bodies[0].thermalJ!, 7)
  expect(heat + stats.ambientJ + stats.gasJ + stats.gasWorkJ + 438600 * stats.condensateKg)
    .toBeCloseTo(initial + stats.heatingJ + stats.impactJ, 5)
  for (const p of cells) {
    expect(Math.PI * p.radius ** 2 * p.depth * 1000).toBeCloseTo(p.kg, 10)
    expect(p.temperatureC).toBeLessThanOrEqual(p.boilingC!)
  }
}

// Isolate transport from advection. The solid and wall are real Rapier
// colliders, the two same-source parcels have deliberately separated poses.
function pair(x1: number, t1: number, x2: number, t2: number, z = 0) {
  const w = new RAPIER.World(still)
  physics.push(w)
  const b = spawn(w, id(1), 'test', 'Ice', vec3((x1+x2)/2, .05, z))
  b.liquid = b.flowing = true
  b.collider.setSensor(true)
  const parcel = (x: number, t: number, parcelId: number): WaterCell => ({
    source: b.handle, parcelId, position: vec3(x,.05,z), kg: .125, temperatureC: t, heatJ: liquidHeat(.125,t),
    velocity: vec3(parcelId,0,0), radius: .028, depth: .05, grounded: false,
  })
  const cells = [parcel(x1,t1,0), parcel(x2,t2,1)]
  const joules = b.heat = cells[0].heatJ! + cells[1].heatJ!
  const stats = emptyMatter(), effects: WorldEffect[] = []
  function step(gas = new Atmosphere(), walls: Body[] = [], solids: Body[] = []) {
    thermalStep([b,...solids], walls, still, effects, stats, gas, cells)
    gas.evaporate(b, stats, effects, cells)
  }
  return { w, cells, stats, b, effects, joules, step }
}

describe('逐水团传热与汽化', () => {
  it('局部加热只修改命中水团，同步句柄总焓，保留已发布的历史帧', async () => {
    const { w, host, first } = await field()
    const [a,b] = first.water!
    expect(new Set(first.water!.map(p => p.parcelId)).size).toBe(13)
    expect(host.quoteMatter!('heat_water', [a.position,100n])).toBe(100)
    expect(host.call('water_temp_at', [a.position])).toBeCloseTo(20, 9)
    host.call('heat_water', [a.position,100n])
    expect(host.call('water_temp_at', [a.position])).toBeCloseTo(20 + 1600 / (.25/13 * 4180), 7)
    expect(host.call('water_temp_at', [b.position])).toBeCloseTo(20, 9)
    expect(host.call('heat_of', [a.source])).toBeCloseTo(initial + 1600, 7)
    host.call('heat', [a.source,100n])
    expect(host.call('water_temp_at', [b.position])).toBeCloseTo(20 + 1600 / (.25 * 4180), 7)
    const next = w.step()
    expect(next.water!.find(p => p.parcelId === a.parcelId)!.temperatureC).toBeGreaterThan(40)
    expect(next.water!.find(p => p.parcelId === b.parcelId)!.temperatureC).toBeGreaterThan(21)
    expect(a.temperatureC).toBeCloseTo(20, 9)
    expect(a.heatJ).toBeCloseTo(initial / 13, 8)
    balance(next)
  })

  it('平均温度未到沸点时，单个水团能先汽化再干涸，邻居保持原质量且不重生', async () => {
    const { w, host, first } = await field()
    const hot = first.water![0]
    host.call('heat_water', [hot.position, 700n])
    const partial = w.step()
    const wet = partial.water!.find(p => p.parcelId === hot.parcelId)!
    expect(partial.bodies[0].temperatureC).toBeLessThan(40)
    expect(partial.effects.filter(e => e.type === 'steam')).toHaveLength(1)
    expect(partial.effects.find(e => e.type === 'steam')!.position).toEqual(hot.position)
    expect(wet.temperatureC).toBeCloseTo(100)
    expect(wet.kg).toBeLessThan(hot.kg)
    expect(partial.water!.filter(p => p.kg === hot.kg)).toHaveLength(12)
    balance(partial)
    host.call('heat_water', [wet.position, 6000n])
    for (let i = 0; i < 60; i++) {
      const f = w.step()
      expect(f.water).toHaveLength(12)
      expect(f.water!.some(p => p.parcelId === hot.parcelId)).toBe(false)
      expect(f.matter!.evaporatedKg).toBeCloseTo(hot.kg, 10)
      balance(f)
    }
    expect(wet.kg).toBeGreaterThan(0)
  })

  it('整份传热立即改变局部读数，水团间保留温差，收发两端相加不变', async () => {
    const { w, host, first } = await field()
    const [a,b] = first.water!
    const sink = host.call('summon', ['Ice', vec3(1, 2, 0)]) as EntityHandle
    host.call('heat_water', [a.position, 100n])
    const sent = host.call('transfer_heat', [a.source, sink, 10n])
    expect(sent).toBe(2560)
    const cold = host.call('water_temp_at', [b.position]) as number
    const hot = host.call('water_temp_at', [a.position]) as number
    expect(cold).toBeCloseTo(20 - 2560 / (.25 * 4180), 7)
    expect(hot - cold).toBeCloseTo(1600 / (.25/13 * 4180), 7)
    expect(host.call('heat_of', [sink])).toBe(sent)
    const f = w.step()
    expect(f.matter!.transferJ).toBe(sent)
    expect(f.water!.reduce((q,p) => q+p.heatJ!, 0) + f.bodies[1].thermalJ! + f.matter!.ambientJ)
      .toBeCloseTo(initial + 1600, 6)
  })

  it('同一水样的接触水团双向交换热量，不穿墙、不跨空隙，扩散独立于固体接触计量', () => {
    for (const obstacle of ['none','wall','air']) {
      const { w, b, joules, cells, stats, step } = pair(-.023,85,.023,5)
      const wall = spawn(w, id(3), 'obstacle', 'Stone', still, { halfX: .001, halfZ: .5, height: .5 })
      if (obstacle === 'air') cells[1].position.y += .08
      step(undefined, obstacle === 'wall' ? [wall] : [])
      expect(stats.contactJ).toBe(0)
      expect(b.heat + stats.ambientJ).toBeCloseTo(joules, 7)
      if (obstacle === 'none') {
        expect(stats.diffusionJ).toBeGreaterThan(0)
        expect(cells[0].temperatureC).toBeLessThan(84.9)
        expect(cells[1].temperatureC).toBeGreaterThan(5.1)
        expect(cells[0].temperatureC).toBeGreaterThan(cells[1].temperatureC)
      } else expect(stats.diffusionJ).toBe(0)
    }
  })

  it.each([100, 0])('只有真正接触 %i °C 金属的局部水团参与冷热交换', t => {
    const { w, b, cells, stats, step, joules } = pair(-.02,20,-1.7,20)
    const plate = spawn(w, id(2), 'fixed', 'Cube', vec3(.65,.65,0))
    const q = plate.heat = (t - 20) * 450
    step(undefined, [], [plate])
    expect(stats.contactJ).toBeGreaterThan(0)
    expect((cells[0].temperatureC - 20) * (t - 20)).toBeGreaterThan(0)
    expect(cells[1].temperatureC).toBeCloseTo(20, 8)
    expect(b.heat + plate.heat + stats.ambientJ).toBeCloseTo(joules + q, 7)
  })

  it('水团跨越承压舱壁时，在各自的局部沸点相变，只有露天部分闪蒸', () => {
    const { b, joules, cells, stats, effects, step } = pair(0,103,1.5,103)
    const gas = new Atmosphere([{ center: vec3(0,.5,0), half: vec3(.5,.5,.5), burstPa: 2e5 }])
    const chamber = gas.cells[0]
    chamber.dry *= 1.8
    step(gas)
    expect(cells[0].boilingC).toBeGreaterThan(103)
    expect(cells[0].kg).toBe(.125)
    expect(cells[1].boilingC).toBeCloseTo(100)
    expect(cells[1].kg).toBeLessThan(.125)
    expect(chamber.steam).toBe(0)
    expect(effects.find(e => e.type === 'steam')!.position).toEqual(cells[1].position)
    expect(b.mass + stats.escapedSteamKg).toBeCloseTo(.25, 9)
    expect(b.heat + stats.ambientJ + chamber.heat).toBeCloseTo(joules, 7)
  })
})
