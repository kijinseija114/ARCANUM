import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { color, vec3 } from '../../src/contracts/values'
import type { ArrayValue, BodyKind, EntityHandle, Value, Vec3 } from '../../src/contracts/values'
import type { HostName, Simulation } from '../../src/contracts/world'
import { createWorld } from '../../src/world'

let world: Simulation
const call = (name: HostName, ...args: Value[]) => world.call(name, args)
const summon = (kind: BodyKind, pos: Vec3) => call('summon', kind, pos) as EntityHandle
const position = (body: EntityHandle) => call('position_of', body) as Vec3
const velocity = (body: EntityHandle) => call('velocity_of', body) as Vec3
const query = (point: Vec3, radius: number) => (call('query_sphere', point, radius) as ArrayValue).items
const advance = (ticks: number) => { for (let i = 0; i < ticks; i++) world.step() }
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

beforeEach(async () => { world = await createWorld() })
afterEach(() => { world.dispose() })

describe('fixed steps and host instruction ordering', () => {
  it('keeps the crystal aloft, moves the kinematic target and stays quiet at rest', () => {
    expect(world.frame.tick).toBe(0)
    expect(world.entityCount).toBe(0)
    expect(world.frame.bodies).toHaveLength(9)
    expect(position(world.focus).y).toBeCloseTo(1.65)
    const moving = world.frame.bodies.find(b => b.role === 'moving')!.handle
    for (let i = 0; i < 60; i++) {
      const frame = world.step()
      expect(frame.collisions).toHaveLength(0)
      expect(frame.effects).toHaveLength(0)
    }
    expect(world.frame.tick).toBe(60)
    expect(position(moving).x).toBeCloseTo(5.4 + 1.8 * Math.sin(0.9))
    expect(position(world.focus).y).toBeCloseTo(1.65)
    call('apply_impulse', world.focus, vec3(2, 0, 0))
    advance(60)
    expect(position(world.focus).x).toBeGreaterThan(0.4)
    expect(velocity(world.focus).x).toBeLessThan(0.5)
  })

  it('observes freshly created and removed colliders before the first step', () => {
    const origin = vec3(0, 8, 0), direction = vec3(100, 0, 0)
    const far = summon('Cube', vec3(6, 8, 0))
    const near = summon('Stone', vec3(3, 8, 0))
    expect(query(origin, 8)).toEqual([world.focus, far, near])
    expect(query(origin, 2.8)).toEqual([near]) // intersects the surface only
    expect(call('raycast', origin, direction, 8)).toEqual(near)
    expect(call('is_alive', call('raycast', origin, direction, 2) as EntityHandle)).toBe(false)
    call('destroy', near)
    expect(query(origin, 8)).toEqual([world.focus, far])
    expect(call('raycast', origin, direction, 8)).toEqual(far)
    call('destroy', far)
    const miss = call('raycast', origin, direction, 8) as EntityHandle
    expect(call('is_alive', miss)).toBe(false)
    expect(call('is_dynamic', miss)).toBe(false)
    expect(() => call('position_of', miss)).toThrow(/失效/)
  })

  it('applies impulses immediately, replaces velocity and integrates the sum of forces for one step', () => {
    const cube = summon('Cube', vec3(0, 6, 0))
    call('set_gravity', cube, 0)
    call('apply_force', cube, vec3(20, 0, 0))
    call('apply_impulse', cube, vec3(2, 0, 0))
    expect(velocity(cube).x).toBeCloseTo(2)
    call('set_velocity', cube, vec3(0, 0, 0))
    call('apply_force', cube, vec3(40, 0, 0))
    expect(velocity(cube).x).toBe(0)
    world.step()
    const afterForce = velocity(cube).x
    expect(afterForce).toBeCloseTo(1, 1)
    expect(position(cube).y).toBeCloseTo(6)
    world.step()
    expect(velocity(cube).x).toBeLessThan(afterForce)
    expect(velocity(cube).x).toBeGreaterThan(0.95)
  })

  it('copies values and publishes visual effects for exactly one step', () => {
    const site = vec3(0, 7, 0), red = color(1, 0, 0)
    const orb = summon('Light', site)
    call('set_color', orb, red)
    call('emit_light', site, red, 10)
    call('emit_particles', site, red, 24n)
    call('apply_impulse', orb, vec3(1, 0, 0))
    site.x = 50
    red.r = 0
    const frame = world.step()
    expect(frame.effects.map(e => e.type)).toEqual(['summon', 'light', 'particles', 'impulse'])
    expect(frame.effects[2]).toMatchObject({ strength: 24, position: { x: 0 }, color: { r: 1 } })
    expect(frame.bodies.at(-1)?.color.r).toBe(1)
    expect(world.step().effects).toHaveLength(0)
    expect(frame.effects).toHaveLength(4)
    call('destroy', orb)
    expect(world.step().effects.map(e => e.type)).toEqual(['destroy'])
  })
})

describe('capabilities, safety limits and lifecycle', () => {
  it('keeps fixed and moving targets readable but protects them from mutation', () => {
    for (const target of world.frame.bodies.filter(b => ['fixed', 'moving'].includes(b.role))) {
      const { x, y, z } = target.position
      expect(call('raycast', vec3(x, y, z + 3), vec3(0, 0, -1), 5)).toEqual(target.handle)
      expect(call('is_alive', target.handle)).toBe(true)
      expect(call('is_dynamic', target.handle)).toBe(false)
      expect(query(target.position, 2)).not.toContainEqual(target.handle)
      expect(() => call('apply_force', target.handle, vec3(0, 1, 0))).toThrow(/动态实体/)
      expect(() => call('set_color', target.handle, color(1, 0, 0))).toThrow(/动态实体/)
      expect(() => call('set_gravity', target.handle, 0)).toThrow(/动态实体/)
    }
    expect(() => call('destroy', world.focus)).toThrow(/本次施法/)
    expect(() => call('attach_constraint', world.focus, world.focus, 3)).toThrow(/自身/)
    expect(() => call('orbit', world.focus, world.focus, 3, 0)).toThrow(/自身/)
  })

  it('rejects invalid host calls before mutating Rapier or publishing an effect', () => {
    const p = position(world.focus)
    expect(() => call('summon', 'Crystal')).toThrow(/参数/)
    expect(() => call('summon', 'Unknown' as BodyKind, p)).toThrow(/形状/)
    expect(() => call('summon', 'Cube', vec3(Infinity, 0, 0))).toThrow(/有限数/)
    expect(() => call('apply_impulse', world.focus, vec3(0, NaN, 0))).toThrow(/有限数/)
    expect(() => call('apply_force', world.focus, vec3(0, 0, 1e300))).toThrow(/有限数/)
    expect(() => call('raycast', p, vec3(0, 0, 0), 5)).toThrow(/零向量/)
    expect(() => call('query_sphere', p, -1)).toThrow(/半径/)
    expect(() => call('emit_light', p, color(0, 1.1, 0), 1)).toThrow(/通道/)
    expect(() => call('emit_particles', p, color(1, 1, 1), 1n << 300n)).toThrow(/粒子/)
    expect(() => call('position_of', 17)).toThrow(/句柄/)
    expect(() => call('bad_call' as HostName, p)).toThrow(/未知/)
    expect(world.step().effects).toHaveLength(0)
    expect(world.entityCount).toBe(0)
    expect(position(world.focus)).toEqual(p)
  })

  it('bounds speed, impulse and net force by magnitude', () => {
    const body = summon('Cube', vec3(0, 6, 0))
    call('set_gravity', body, 0)
    call('set_velocity', body, vec3(3000, 4000, 0))
    expect(velocity(body).x).toBeCloseTo(28.8)
    expect(velocity(body).y).toBeCloseTo(38.4)
    call('set_velocity', body, vec3(0, 0, 0))
    call('apply_impulse', body, vec3(100, 0, 0))
    expect(velocity(body).x).toBeCloseTo(48)
    call('set_velocity', body, vec3(0, 0, 0))
    call('apply_force', body, vec3(500, 0, 0))
    call('apply_force', body, vec3(500, 0, 0))
    const frame = world.step()
    expect(velocity(body).x).toBeCloseTo(10, 1)
    expect(frame.effects.find(e => e.type === 'impulse')?.strength).toBe(80)
  })

  it('invalidates removed, reset and foreign handles, including when IDs coincide', async () => {
    const first = world.focus
    const orb = summon('Shard', vec3(0, 7, 0))
    call('destroy', orb)
    const second = summon('Shard', vec3(0, 7, 0))
    expect(call('is_alive', orb)).toBe(false)
    expect(call('is_dynamic', orb)).toBe(false)
    expect(() => call('destroy', orb)).toThrow(/失效/)
    expect(world.isAlive(second)).toBe(true)
    const other = await createWorld()
    try {
      expect(world.isAlive(other.focus)).toBe(false)
    } finally {
      other.dispose()
    }
    world.reset()
    expect(world.focus.id).toBe(first.id)
    expect(world.focus.generation).not.toBe(first.generation)
    expect(world.isAlive(first)).toBe(false)
    expect(world.isAlive(second)).toBe(false)
    expect(() => call('set_velocity', first, vec3(5, 0, 0))).toThrow(/失效/)
    expect(world.frame.tick).toBe(0)
    expect(world.entityCount).toBe(0)
    world.dispose()
    expect(world.isAlive(world.focus)).toBe(false)
    expect(() => world.step()).toThrow(/释放/)
    expect(() => call('position_of', world.focus)).toThrow(/释放/)
  })

  it('cancels pending work on stop, but commits final actions on normal return', () => {
    const orb = summon('Light', vec3(0, 8, 0))
    call('orbit', orb, world.focus, 5, 2)
    call('apply_force', world.focus, vec3(120, 0, 0))
    world.clearCast()
    expect(world.isAlive(orb)).toBe(false)
    expect(world.step().effects).toHaveLength(0)
    expect(velocity(world.focus).x).toBe(0)
    const blue = color(0.1, 0.6, 1)
    call('apply_force', world.focus, vec3(120, 0, 0))
    call('set_color', world.focus, blue)
    call('emit_light', position(world.focus), blue, 8)
    world.finishCast!()
    const frame = world.step()
    expect(velocity(world.focus).x).toBeGreaterThan(0.9)
    expect(frame.bodies.find(body => body.role === 'focus')?.color).toEqual(blue)
    expect(frame.effects.map(e => e.type)).toEqual(['light'])
    expect(world.step().effects).toHaveLength(0)
  })

  it('rejects excess visual allocations atomically and frees capacity every step', () => {
    const site = vec3(0, 7, 0)
    for (let i = 0; i < 1024; i++) call('emit_light', site, color(1, 1, 1), 1)
    expect(() => summon('Light', site)).toThrow(/1024/)
    expect(world.entityCount).toBe(0)
    expect(world.step().effects).toHaveLength(1024)
    expect(world.isAlive(summon('Light', site))).toBe(true)
  })
})

describe('Rapier contacts and constraints', () => {
  it('reports a real floor contact with pre-solver speed and upward normal', () => {
    const stone = summon('Stone', vec3(2, 2.4, 0))
    for (let i = 0; i < 60 && !world.frame.collisions.length; i++) world.step()
    const [event] = world.frame.collisions
    expect(event.entity).toEqual(stone)
    expect(world.isAlive(event.other)).toBe(true)
    expect(call('is_dynamic', event.other)).toBe(false)
    expect(event.point.y).toBeCloseTo(0, 1)
    expect(event.normal.y).toBeGreaterThan(0.99)
    expect(event.speed).toBeGreaterThan(5)
    expect(world.frame.effects.map(e => e.type)).toEqual(['impact'])
    advance(90)
    expect(position(stone).y).toBeCloseTo(0.35, 1)
    expect(world.frame.collisions).toHaveLength(0)
  })

  it('emits opposite normals, with one event per dynamic participant and only one impact', () => {
    const proj = summon('Light', vec3(-2, 6, 0))
    const block = summon('Cube', vec3(0, 6, 0))
    call('set_gravity', block, 0)
    call('set_velocity', proj, vec3(12, 0, 0))
    for (let i = 0; i < 30 && !world.frame.collisions.length; i++) world.step()
    const [first, second] = world.frame.collisions
    expect(first).toMatchObject({ entity: proj, other: block })
    expect(second).toMatchObject({ entity: block, other: proj })
    expect(first.normal.x).toBeLessThan(-0.99)
    expect(second.normal.x).toBeGreaterThan(0.99)
    expect(first.point).toEqual(second.point)
    expect(first.speed).toBeGreaterThan(10)
    expect(velocity(block).x).toBeGreaterThan(0)
    expect(world.frame.effects.filter(e => e.type === 'impact')).toHaveLength(1)
  })

  it.each(['fixed', 'moving'])('mirrors the contact onto a subscribed %s target', role => {
    const target = world.frame.bodies.find(body => body.role === role)!
    const { x, y, z } = target.position
    const light = summon('Light', vec3(x, y, z + 2))
    call('set_velocity', light, vec3(0, 0, -30))
    for (let i = 0; i < 8 && !world.frame.collisions.length; i++) world.step()
    const [incoming, received] = world.frame.collisions
    expect(incoming).toMatchObject({ entity: light, other: target.handle })
    expect(received).toMatchObject({ entity: target.handle, other: light })
    expect(received.speed).toBeGreaterThan(25)
    expect(received.normal.z).toBeLessThan(-0.95)
    expect(world.step().collisions).toHaveLength(0)
  })

  it('allows impacts on an orbit and recovers its path through bounded correction', () => {
    const center = summon('Light', vec3(0, 6, 0))
    const orb = summon('Light', vec3(3, 6, 0))
    const obstacle = summon('Cube', vec3(2.12, 6, 2.12))
    call('set_gravity', obstacle, 0)
    call('orbit', orb, center, 3, Math.PI / 2)
    let hit = false
    for (let i = 0; i < 120; i++) {
      const frame = world.step()
      if (frame.collisions.some(event => event.entity.id === orb.id && event.other.id === obstacle.id)) hit = true
    }
    expect(hit).toBe(true)
    expect(distance(position(orb), vec3(-3, 6, 0))).toBeLessThan(0.1)
  })

  it('keeps 512 lights and shards weightless without pairwise collision events', () => {
    for (let i = 0; i < 512; i++) {
      summon(i % 2 ? 'Light' : 'Shard', vec3((i % 32 - 16) * 0.25, 6, Math.floor(i / 32) * 0.25))
    }
    expect(() => summon('Light', vec3(0, 6, 0))).toThrow(/512/)
    expect(world.entityCount).toBe(512)
    advance(3)
    expect(world.frame.collisions).toHaveLength(0)
    expect(world.frame.bodies.at(-1)?.position.y).toBeCloseTo(6)
    world.clearCast()
    expect(world.entityCount).toBe(0)
    expect(world.frame.bodies).toHaveLength(9)
  })

  it('bounds local density independently for solids and sparks before allocating a body', () => {
    const site = vec3(1, 6, 0)
    for (let i = 0; i < 32; i++) summon(i % 2 ? 'Cube' : 'Stone', site)
    expect(() => summon('Crystal', site)).toThrow(/过密/)
    for (let i = 0; i < 128; i++) summon(i % 2 ? 'Light' : 'Shard', site)
    expect(() => summon('Light', site)).toThrow(/过密/)
    expect(world.entityCount).toBe(160)
  })

  it('supports orbiting 64 lights launched together without spark-to-spark contacts', () => {
    const lights = Array.from({ length: 64 }, () => summon('Light', vec3(1.5, 4, 0)))
    for (const light of lights) call('orbit', light, world.focus, 5, 2)
    advance(60)
    expect(world.frame.collisions).toHaveLength(0)
    for (const light of lights) {
      const p = position(light)
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(5, 1)
      expect(p.y).toBeCloseTo(4, 1)
    }
  })

  it('limits the event queue in stable order while preserving the overflow count', () => {
    const lights = Array.from({ length: 300 }, (_, i) =>
      summon('Light', vec3((i % 30 - 15) * 0.25, 0.14, 3 + Math.floor(i / 30) * 0.25)))
    const frame = world.step()
    expect(frame.collisions.map(event => event.entity)).toEqual(lights.slice(0, 256))
    expect(frame.droppedCollisions).toBe(44)
    world.clearCast()
    expect(world.step().collisions).toHaveLength(0)
  })

  it('uses a real maximum-distance joint and removes its old anchor on destruction', () => {
    const anchor = world.frame.bodies.find(body => body.role === 'fixed')!.handle
    const center = position(anchor)
    const orb = summon('Light', vec3(center.x + 1, center.y, center.z))
    call('attach_constraint', orb, anchor, 3)
    call('attach_constraint', orb, anchor, 1.5)
    call('set_velocity', orb, vec3(6, 0, 0))
    advance(40)
    expect(distance(center, position(orb))).toBeLessThanOrEqual(1.55)
    call('destroy', orb)
    const free = summon('Light', vec3(center.x + 1, center.y, center.z))
    call('set_velocity', free, vec3(6, 0, 0))
    advance(40)
    expect(distance(center, position(free))).toBeGreaterThan(3)
  })

  it('follows a moving center, preserving the initial phase and relative height', () => {
    const center = summon('Light', vec3(0, 5, 0))
    const orb = summon('Light', vec3(0, 6, 3))
    call('set_velocity', center, vec3(0.75, 0.5, 0))
    for (let tick = 0; tick < 60; tick++) {
      call('orbit', orb, center, 3, Math.PI / 2)
      world.step()
    }
    const p = position(orb), c = position(center)
    expect(p.x - c.x).toBeCloseTo(-3, 1)
    expect(p.z - c.z).toBeCloseTo(0, 1)
    expect(p.y - c.y).toBeCloseTo(1, 1)
    call('destroy', center)
    call('set_velocity', orb, vec3(0, 0, 0))
    advance(5)
    expect(position(orb)).toEqual(p)
  })
})
