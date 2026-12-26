import { describe, expect, it } from 'vitest'
import { emit, verify, type Bytecode } from '../../src/bytecode'
import { decode, deserialize, encode, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { vec3, type HostAPI, type WorldFrame } from '../../src/contracts'
import { fieldSpells } from '../../src/field/spells'
import { horizontal } from '../../src/field/motion'
import { obstacles } from '../../src/field/village/map'
import { createVM } from '../../src/vm'
import { createFieldWorld, createWorld } from '../../src/world'

type Spell = typeof fieldSpells[number]
const wand = vec3(0.6, 1.65, 5.5)
const circle = vec3(0, 0.12, 4)
const aim = vec3(0, 1.25, -2)
const casterAt = (tick: number) => vec3(Math.min(5, tick / 30), 0, 6)
const stars = (f: WorldFrame) => f.bodies.filter(b => b.role === 'summoned')

function program(spell: Spell) {
  const result = compile(spell.source)
  expect(result.diagnostics).toEqual([])
  const saved = serialize(encode(result.ir!))
  const code = emit(decode(deserialize(saved)))
  expect(verify(code)).toEqual([])
  expect(code.functions[code.entry]).toMatchObject({ name: spell.name, paramCount: 0 })
  expect(code.mana).toBe(spell.mana)
  return code
}

function run(code: Bytecode, host: HostAPI, world: { frame: WorldFrame; step(): WorldFrame }) {
  const vm = createVM(code, host, { entities: 128, tasks: 128 })
  vm.start()
  const frames: WorldFrame[] = []
  let births = 0, deaths = 0
  while (vm.status === 'running') {
    vm.tick(world.frame.collisions)
    const frame = world.step()
    for (const effect of frame.effects) {
      if (effect.type === 'summon') births++
      if (effect.type === 'destroy') deaths++
    }
    frames.push(frame)
  }
  const result = vm.inspect()
  expect(result.trap).toBeUndefined()
  expect(result).toMatchObject({ status: 'completed', heap: 0, subscriptions: 0, tasks: [], events: [] })
  expect(host.entityCount).toBe(0)
  expect(deaths).toBe(births)
  expect(births).toBeGreaterThan(0)
  return { frames, spent: code.mana - result.mana, ticks: result.tick }
}

function checkField(spell: Spell, ground: boolean, { frames, spent, ticks }: ReturnType<typeof run>) {
  const peak = Math.max(...frames.map(f => stars(f).length))
  const site = ground ? circle : aim
  if (ground && (spell.name === 'JadeWard' || spell.name === 'Sunbloom')) {
    const sustained = frames.slice(30, 210).every(f =>
      stars(f).filter(({ position: p }) => p.y >= 0 && p.y <= 5 && horizontal(p, circle) < spell.radius).length >= 10)
    expect(sustained).toBe(true)
  }
  switch (spell.name) {
    case 'Starflare': {
      const target = frames[0].bodies.find(b => b.role === 'fixed')!
      const star = stars(frames[0]).find(b => b.shape === 'Plasma' && b.charge === 64)!
      expect(star.massKg).toBe(.008)
      expect(star.thermalJ).toBeLessThan(1024)
      const v = star.velocity
      expect(target.size).toBeCloseTo(0.65)
      expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThan(40)
      expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(45)
      if (!ground) {
        const origin = frames[0].effects.find(e => e.type === 'summon')!.position
        expect(horizontal(origin, wand)).toBeLessThan(1e-5)
        expect(origin.y).toBeCloseTo(wand.y)
      }
      const hit = frames.findIndex(f => f.collisions.some(e =>
        e.entity.id === star.handle.id && e.other.id === target.handle.id && e.speed > 10))
      expect(hit).toBeGreaterThan(0)
      expect(frames[hit + 1].effects.some(e => e.type === 'particles')).toBe(true)
      expect(peak).toBe(5)
      expect(ticks).toBeGreaterThan(hit)
      expect(frames[hit].magic?.physics?.deliveredJ).toBeGreaterThan(0)
      expect(ticks).toBeLessThanOrEqual(125)
      break
    }
    case 'JadeWard': {
      expect(peak).toBe(18)
      expect(ticks).toBeGreaterThanOrEqual(240)
      expect(ticks).toBeLessThanOrEqual(300)
      for (const tick of [60, 120, 180]) {
        const ring = stars(frames[tick - 1])
        const mean = (key: 'x' | 'z') => ring.reduce((sum, b) => sum + b.position[key], 0) / ring.length
        expect(horizontal({ x: mean('x'), z: mean('z') }, ground ? circle : casterAt(tick))).toBeLessThan(0.23)
      }
      break
    }
    case 'Sunbloom': {
      expect(spent).toBeGreaterThan(14000)
      expect(peak).toBe(30)
      expect(ticks).toBeGreaterThanOrEqual(360)
      const flower = stars(frames[100])
      expect(flower.some(b => b.position.y > 3)).toBe(true)
      expect(flower.filter(b => horizontal(b.position, site) > 3).length).toBeGreaterThanOrEqual(6)
      break
    }
    case 'EmberRain': {
      expect(spent).toBeGreaterThan(16000)
      const rain = frames.flatMap(f => stars(f).filter(b => b.shape === 'Shard'))
      expect(new Set(rain.filter(b => b.position.y > 8 && b.velocity.y < -5).map(b => b.handle.id)).size).toBe(60)
      const impacts = frames.flatMap(f => f.collisions.filter(e => e.other.id === 0 && e.speed > 8))
      expect(impacts.length).toBeGreaterThan(40)
      const petals = frames.flatMap(f => stars(f).filter(b => b.shape === 'Light' && b.velocity.y > 3))
      expect(new Set(petals.map(b => b.handle.id)).size).toBeGreaterThan(100)
      break
    }
    case 'CelestialOrrery': {
      expect(spent).toBeGreaterThanOrEqual(27000)
      expect(spent).toBeLessThanOrEqual(32000)
      expect(peak).toBeGreaterThanOrEqual(100)
      const shells = frames.map(f => stars(f).map(b => horizontal(b.position, site)))
      expect(shells.slice(150, 260).every(rs => rs.filter(r => r < 12).length >= 90)).toBe(true)
      expect(Math.max(...stars(frames[180]).map(b => b.position.y))).toBeGreaterThan(8)
      expect(Math.max(...shells[180])).toBeGreaterThan(6)
      expect(shells.slice(235, 250).some(rs => Math.max(...rs) < 2.2)).toBe(true)
      expect(Math.max(...shells[285])).toBeGreaterThan(6)
      break
    }
  }
}

describe('村庄法术经过符文图重载、虚拟机与物理模拟', () => {
  for (const spell of fieldSpells) {
    it(spell.title + '在工坊、移动施法、地面布阵中正常结束', async () => {
      const code = program(spell)
      const lab = await createWorld()
      try { run(code, lab, lab) } finally { lab.dispose() }
      for (const ground of [false, true]) {
        const world = await createFieldWorld({ obstacles, props: [{ role: 'fixed', shape: 'Cube', position: aim }] })
        try {
          const host = world.openCast({
            id: 1, origin: ground ? circle : wand, aim, ground, caster: () => casterAt(world.frame.tick),
          })
          checkField(spell, ground, run(code, host, world))
        } finally { world.dispose() }
      }
    }, 30000)
  }

  it('天穹日月交会时，法杖能在同一地点展开另一重天环', async () => {
    const code = program(fieldSpells.find(s => s.name === 'CelestialOrrery')!)
    const world = await createFieldWorld({ obstacles, props: [] })
    try {
      const caster = () => casterAt(0)
      const seal = createVM(code, world.openCast({ id: 1, origin: circle, aim, ground: true, caster }))
      const staff = createVM(code, world.openCast({ id: 2, origin: wand, aim: circle, ground: false, caster }))
      // 错开二十拍，让第二重天环的召唤点与第一重收缩时的星群相遇。
      seal.start()
      let peak = 0
      for (let tick = 0; tick < 500; tick++) {
        if (tick === 120) staff.start()
        seal.tick(world.frame.collisions)
        staff.tick(world.frame.collisions)
        world.step()
        peak = Math.max(peak, world.entityCount)
        if (seal.status === 'completed' && staff.status === 'completed') break
      }
      for (const vm of [seal, staff]) {
        expect(vm.inspect().trap).toBeUndefined()
        expect(vm.status).toBe('completed')
      }
      expect(peak).toBe(216)
      expect(world.entityCount).toBe(0)
    } finally { world.dispose() }
  }, 30000)
})
