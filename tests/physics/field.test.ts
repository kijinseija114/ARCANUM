import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { color, vec3 } from '../../src/contracts'
import type { ArrayValue, EntityHandle, HostAPI, HostName, Value, Vec3 } from '../../src/contracts'
import { createVM } from '../../src/vm'
import { createFieldWorld, createWorld, type FieldCastContext, type FieldWorld } from '../../src/world'

let field: FieldWorld
const blue = color(0.25, 0.5, 1)
const context = (id: number): FieldCastContext => ({
  id, origin: vec3(0, 1.4, 4), aim: vec3(5, 3, 0), caster: () => vec3(0, 0, 4), ground: false,
})
const open = (id: number) => field.openCast(context(id))
const light = (host: HostAPI, at: Vec3) => host.call('summon', ['Light', at]) as EntityHandle
const advance = (ticks: number) => { for (let i = 0; i < ticks; i++) field.step() }

beforeEach(async () => {
  field = await createFieldWorld({
    obstacles: [{ x: 7, z: 0, halfX: 1.75, halfZ: 0.04, height: 3, yaw: Math.PI / 2 }],
    props: [
      { role: 'focus', shape: 'Crystal', position: vec3(-8, 2, 0) },
      { role: 'test', shape: 'Cube', position: vec3(-5, 2, -4) },
      { role: 'fixed', shape: 'Cube', position: vec3(-8, 2, -4) },
      { role: 'moving', shape: 'Cube', position: vec3(3, 2, -5), color: blue },
    ],
  })
})
afterEach(() => field.dispose())

describe('cast input and scenery', () => {
  it('keeps the original workbench and supplies usable defaults', async () => {
    const lab = await createWorld()
    try {
      expect(lab.frame.bodies).toHaveLength(9)
      expect(lab.call('cast_origin', [])).toEqual(vec3(0, 1.4, 4))
      expect(lab.call('cast_aim', [])).toEqual(lab.call('position_of', [lab.focus]))
      expect(lab.call('caster_position', [])).toEqual(vec3(0, 0, 4))
      expect(lab.call('ground_cast', [])).toBe(false)
      light(lab, vec3(0, 5, 0))
      expect(lab.step().bodies.at(-1)).not.toHaveProperty('castId')
    } finally { lab.dispose() }
  })

  it('freezes the cast point and aim, while reading live foot positions by value', () => {
    const input = context(0), feet = vec3(3, 0, 4)
    const host = field.openCast({ ...input, caster: () => feet, ground: true })
    input.origin.y = 15
    input.aim.x = 12
    const aim = host.call('cast_aim', []) as Vec3
    aim.y = 10
    expect(host.call('cast_origin', [])).toEqual(vec3(0, 1.4, 4))
    expect(host.call('cast_aim', [])).toEqual(vec3(5, 3, 0))
    expect(host.call('ground_cast', [])).toBe(true)
    const prior = host.call('caster_position', [])
    feet.z = 12
    expect(prior).toEqual(vec3(3, 0, 4))
    expect(host.call('caster_position', [])).toEqual(feet)
    expect(() => host.call('cast_origin', [true])).toThrow(/参数/)
  })

  it('keeps building colliders hidden, assigns stable prop IDs and supports the far corners', () => {
    const host = open(1)
    expect(field.frame.bodies.map(b => b.handle.id)).toEqual([1, 2, 3, 4])
    expect(field.frame.bodies.every(body => !('castId' in body))).toBe(true)
    const wall = host.call('raycast', [vec3(4, 1, 0.8), vec3(1, 0, 0), 6]) as EntityHandle
    expect(wall.id).toBeLessThan(0)
    expect(host.isAlive(wall)).toBe(true)
    expect(host.call('is_dynamic', [wall])).toBe(false)
    const stone = host.call('summon', ['Stone', vec3(43, 2, 43)]) as EntityHandle
    advance(60)
    expect((host.call('position_of', [stone]) as Vec3).y).toBeCloseTo(0.35, 1)
    const moving = field.frame.bodies[3]
    expect(moving).toMatchObject({ color: blue, position: { y: 2, z: -5 } })
    expect(moving.position.x).toBeCloseTo(3 + 2 * Math.sin(0.9))
  })
})

describe('one Rapier field, independent VM hosts', () => {
  it('runs six VMs, stops one circle and delivers a high-speed impact on a rotated 8 cm wall', () => {
    const result = compile(`spell Beacon(target: Entity) {
      let site = cast_origin();
      let orb = summon(Light, site);
      if ground_cast() {
        for i in 0..12 {
          emit_light(caster_position(), color(0, 1, 1), 3);
          wait_ticks(1);
        }
      } else {
        set_velocity(orb, normalize(cast_aim() - site) * 48.0);
        on_collision(orb, |e| {
          emit_particles(e.point, color(1, 0.5, 0), 19);
          destroy(e.entity);
        });
        wait_ticks(10);
      }
      if is_alive(orb) { destroy(orb); }
    }`)
    expect(result.diagnostics).toEqual([])
    const code = emit(result.ir!)
    const feet = vec3(2, 0, 4)
    const machines = Array.from({ length: 6 }, (_, id) => {
      const host = field.openCast({
        id, ground: id > 0, caster: () => feet, aim: vec3(9, 2, 0.8),
        origin: id ? vec3(id, 0.2, 8) : vec3(5, 2, 0.8),
      })
      const vm = createVM(code, host)
      vm.start(field.frame.bodies[0].handle)
      vm.tick()
      expect(vm.inspect()).toMatchObject({ status: 'running', entities: 1 })
      return vm
    })
    const first = field.step()
    expect(first.bodies.slice(4).map(body => body.castId)).toEqual([0, 1, 2, 3, 4, 5])
    machines[1].stop()
    expect(field.entityCount).toBe(5)
    expect(field.frame.effects.filter(e => e.type === 'light')).toHaveLength(4)
    feet.x = 10
    let hit = 0, callback = 0
    for (let i = 0; i < 14; i++) {
      const events = field.frame.collisions
      for (const vm of machines) vm.tick(events)
      const frame = field.step()
      if (!i) {
        const lights = frame.effects.filter(e => e.type === 'light')
        expect(lights).toHaveLength(4)
        expect(lights.every(e => e.position.x === 10)).toBe(true)
      }
      for (const event of frame.collisions.filter(e => e.other.id < 0)) {
        expect(event.entity).toEqual(first.bodies[4].handle)
        expect(event.normal.x).toBeLessThan(-0.99)
        expect(event.speed).toBeGreaterThan(45)
        hit = frame.tick
      }
      if (frame.effects.some(e => e.type === 'particles' && e.strength === 19)) callback = frame.tick
    }
    expect(hit).toBeGreaterThan(0)
    expect(callback).toBe(hit + 1)
    expect(machines.map(vm => vm.status)).toEqual(['completed', 'stopped', ...Array(4).fill('completed')])
    expect(field.entityCount).toBe(0)
  })

  it('allows foreign observations and collisions but rejects mutation through either end of a joint', () => {
    const a = open(1), b = open(2)
    const cube = a.call('summon', ['Cube', vec3(0, 5, 0)]) as EntityHandle
    const orb = light(b, vec3(-2, 5, 0))
    a.call('set_gravity', [cube, 0])
    expect(b.call('is_alive', [cube])).toBe(true)
    expect(b.call('is_dynamic', [cube])).toBe(false)
    expect(b.call('position_of', [cube])).toEqual(vec3(0, 5, 0))
    expect(b.call('raycast', [vec3(3, 5, 0), vec3(-1, 0, 0), 5])).toEqual(cube)
    const query = b.call('query_sphere', [vec3(0, 5, 0), 15]) as ArrayValue
    expect(query.items).toEqual([...field.frame.bodies.slice(0, 2).map(p => p.handle), orb])
    const operations: [HostName, ...Value[]][] = [
      ['destroy', cube], ['set_color', cube, blue], ['set_gravity', cube, 0],
      ['set_velocity', cube, vec3(3, 0, 0)], ['apply_force', cube, vec3(3, 0, 0)],
      ['apply_impulse', cube, vec3(3, 0, 0)], ['attach_constraint', orb, cube, 2],
      ['attach_constraint', cube, orb, 2], ['orbit', orb, cube, 2, 2], ['orbit', cube, orb, 2, 2],
      ['destroy', field.frame.bodies[0].handle],
    ]
    for (const [name, ...args] of operations) expect(() => b.call(name, args)).toThrow(/本次施法/)
    b.call('set_velocity', [orb, vec3(24, 0, 0)])
    for (let i = 0; i < 10 && !field.frame.collisions.length; i++) field.step()
    expect(field.frame.collisions.map(e => e.entity)).toEqual([cube, orb])
    expect((a.call('velocity_of', [cube]) as Vec3).x).toBeGreaterThan(0)
    b.clearCast()
    expect(field.frame.collisions[0].entity).toEqual(cube)
    expect(a.entityCount).toBe(1)
  })

  it('cancels only the stopped cast and commits a finished cast’s last force and effect', () => {
    const stopped = open(8), finished = open(9), running = open(10)
    const focus = field.frame.bodies[0].handle
    for (const host of [stopped, finished, running]) light(host, vec3(2, 7, 1))
    stopped.call('apply_force', [focus, vec3(-600, 0, 0)])
    finished.call('apply_force', [focus, vec3(120, 0, 0)])
    stopped.call('emit_light', [vec3(0, 1, 0), blue, 2])
    finished.call('emit_light', [vec3(0, 1, 0), blue, 8])
    stopped.clearCast()
    finished.finishCast!()
    const frame = field.step()
    expect(frame.effects.filter(e => e.type === 'light').map(e => e.strength)).toEqual([8])
    expect(frame.bodies[0].velocity.x).toBeCloseTo(1, 1)
    expect(frame.bodies.slice(4).map(body => body.castId)).toEqual([10])
    expect([stopped.entityCount, finished.entityCount, running.entityCount]).toEqual([0, 0, 1])
    expect(() => light(finished, vec3(1, 2, 3))).toThrow(/失效/)
  })

  it('isolates a trapped VM after it tries to control another cast through a target handle', () => {
    const active = open(1), failing = open(2)
    const target = light(active, vec3(1, 3, 0))
    const result = compile(`spell Intruder(target: Entity) {
      let orb = summon(Light, vec3(2, 3, 0));
      attach_constraint(orb, target, 2);
    }`)
    expect(result.diagnostics).toEqual([])
    const vm = createVM(emit(result.ir!), failing)
    vm.start(target)
    vm.tick()
    expect(vm.inspect()).toMatchObject({ status: 'trapped', trap: { code: 'HOST_ERROR' } })
    expect(failing.entityCount).toBe(0)
    expect(field.entityCount).toBe(1)
    const frame = field.step()
    expect(frame.effects.map(e => e.type)).toEqual(['summon'])
    expect(frame.bodies.at(-1)).toMatchObject({ castId: 1, handle: target })
  })

  it('clamps combined forces once and preserves the original orbit against a second owner', () => {
    const a = open(1), b = open(2)
    const [focus, cube, anchor] = field.frame.bodies.map(body => body.handle)
    for (const host of [a, b]) host.call('apply_force', [focus, vec3(600, 0, 0)])
    b.call('set_gravity', [cube, 0])
    b.call('orbit', [cube, anchor, 3, Math.PI / 2])
    expect(() => a.call('orbit', [cube, focus, 3, 1])).toThrow(/轨道/)
    expect(field.step().bodies[0].velocity.x).toBeCloseTo(5, 0)
    a.clearCast()
    advance(59)
    const position = b.call('position_of', [cube]) as Vec3
    expect(position.x).toBeCloseTo(-8, 1)
    expect(position.z).toBeCloseTo(-1, 1)
  })

  it('keeps another cast’s maximum-distance joint on shared props and releases it on stop', () => {
    const a = open(1), b = open(2)
    const [, cube, anchor] = field.frame.bodies.map(body => body.handle)
    b.call('set_gravity', [cube, 0])
    b.call('attach_constraint', [cube, anchor, 5])
    a.call('attach_constraint', [cube, anchor, 3])
    a.clearCast()
    b.call('set_velocity', [cube, vec3(8, 0, 0)])
    advance(40)
    const x = (b.call('position_of', [cube]) as Vec3).x
    expect(x).toBeGreaterThan(-4)
    expect(x).toBeLessThan(-2.9)
    b.clearCast()
    const c = open(3)
    // Stopping b also released its gravity controller. Keep the two
    // measurements under identical gravity so we isolate the rope.
    c.call('set_gravity', [cube, 0])
    c.call('set_velocity', [cube, vec3(8, 0, 0)])
    // The released cube now slows under quadratic drag. Check the same
    // crossing after a full second, well beyond both rope limits.
    advance(60)
    expect((c.call('position_of', [cube]) as Vec3).x).toBeGreaterThan(0)
  })

  it('revokes stale hosts on clear, reset and dispose even when a cast ID is reused', () => {
    const a = open(1)
    expect(() => open(1)).toThrow(/占用/)
    a.clearCast()
    const b = open(1)
    const orb = light(b, vec3(0, 1, 0))
    a.clearCast()
    expect(a.isAlive(orb)).toBe(false)
    expect(() => a.call('destroy', [orb])).toThrow(/失效/)
    expect(b.isAlive(orb)).toBe(true)
    field.reset()
    expect(b.entityCount).toBe(0)
    const c = open(1)
    const newOrb = light(c, vec3(0, 1, 0))
    expect(newOrb.id).toBe(orb.id)
    expect(c.isAlive(orb)).toBe(false)
    b.clearCast()
    b.finishCast!()
    expect(() => b.call('destroy', [newOrb])).toThrow(/失效/)
    expect(field.step().bodies.at(-1)?.handle).toEqual(newOrb)
    field.dispose()
    expect(c.isAlive(newOrb)).toBe(false)
    expect(c.entityCount).toBe(0)
    expect(() => open(1)).toThrow(/释放/)
  })

  it('enforces one shared limit for summons and contacts across four casts', () => {
    const hosts = [1, 2, 3, 4].map(open)
    for (let i = 0; i < 512; i++) light(hosts[i % 4], vec3((i % 32) - 16, 0.14, 10 + Math.floor(i / 32)))
    expect(() => light(hosts[1], vec3(0, 4, 0))).toThrow(/512/)
    expect(hosts.map(h => h.entityCount)).toEqual([128, 128, 128, 128])
    const frame = field.step()
    expect(frame.collisions).toHaveLength(256)
    expect(frame.droppedCollisions).toBe(256)
    hosts[1].clearCast()
    expect(field.entityCount).toBe(384)
    expect(field.frame.bodies.filter(body => body.castId === 2)).toHaveLength(0)
    expect(field.frame.bodies).toHaveLength(388)
  })
})
