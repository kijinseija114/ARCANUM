import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emit, verify } from '../../src/bytecode'
import { decode, deserialize, encode, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type HostAPI, type Vec3 } from '../../src/contracts'
import { compose, initialRecipe, materials, measure } from '../../src/app/ballistics'
import { createVM } from '../../src/vm'
import { createFieldWorld, type FieldWorld } from '../../src/world'

const origin = vec3(0, 4, 0)
const context = (id = 1, ground = false) => ({ id, origin, ground, aim: vec3(0, 4, -4), caster: () => origin })
let field: FieldWorld, host: HostAPI
let kicks: Vec3[]
beforeEach(async () => {
  field = await createFieldWorld({ obstacles: [], props: [
    { role: 'test', shape: 'Cube', position: vec3(0, .42, -4) },
  ] })
  kicks = []
  field.attachCharacter({ feet: () => vec3(0, 0, 7), hurt: () => 0, massKg: 70, impulse: v => kicks.push(v) })
  host = field.openCast(context())
})
afterEach(() => field.dispose())
function summon(shape: 'Plasma' | 'Stone' | 'Cube' = 'Plasma', site = origin, caster = host) {
  return caster.call('summon', [shape, site]) as EntityHandle
}
function graph(source: string) {
  const result = compile(source)
  expect(result.diagnostics).toEqual([])
  const code = emit(decode(deserialize(serialize(encode(result.ir!)))))
  expect(verify(code)).toEqual([])
  return code
}
const velocity = (h: EntityHandle) => host.call('velocity_of', [h]) as Vec3
const advance = (n: number) => { for (let i = 0; i < n; i++) field.step() }

describe('装配、动量与做功', () => {
  it('launch 展开为可独立回读的质量、动量、向量与冲量运算，支持既有速度和具名实参', () => {
    const code = graph(`spell Correct() {
      let p = summon(Stone, cast_origin());
      apply_impulse(p, vec3(0, 2, 0));
      launch(direction: vec3(0, 0, -2), joules: 280, entity: p);
    }`)
    const names = code.instructions.map(i => i.name)
    expect(names).toEqual(expect.arrayContaining(['mass_of', 'momentum_of', 'sqrt', 'normalize', 'apply_impulse']))
    expect(names).not.toContain('launch')
    const vm = createVM(code, host)
    vm.start()
    vm.tick()
    expect(vm.inspect().trap).toBeUndefined()
    expect(host.magic!.physics!.workJ).toBeCloseTo(280)
    const recoil = host.magic!.physics!.recoil
    expect(recoil.z).toBeCloseTo(28)
    expect(recoil.y).toBeCloseTo(0)
    expect(kicks).toHaveLength(2)
  })

  it('重物限速以实际增量产生反冲，地面法阵把同样的冲量传给地面', () => {
    const rock = summon('Stone')
    host.call('apply_impulse', [rock, vec3(999, 0, 0)])
    expect(kicks[0].x).toBeCloseTo(-67.2)
    const seal = field.openCast(context(2, true))
    seal.call('set_velocity', [summon('Stone', vec3(0, 7, 0), seal), vec3(48, 0, 0)])
    expect(kicks).toHaveLength(1)
    expect(seal.magic!.physics!.support.x).toBeCloseTo(-67.2)
    expect(field.step().magic!.physics!.workJ).toBeCloseTo(2 * 1612.8)
  })

  it('取消的力不反冲，同步反向施力可相消而两个支点都承受反力', () => {
    const crate = field.frame.bodies[0].handle
    const a = field.openCast(context(2, true)), b = field.openCast(context(3))
    b.call('apply_force', [crate, vec3(500, 0, 0)])
    b.clearCast()
    a.call('apply_force', [crate, vec3(-300, 0, 0)])
    host.call('apply_force', [crate, vec3(300, 0, 0)])
    expect(kicks).toHaveLength(0)
    field.step()
    expect(velocity(crate).x).toBeCloseTo(0)
    expect(kicks[0].x).toBeCloseTo(-5)
    expect(a.magic!.physics!.support.x).toBeCloseTo(5)
  })

  it('不能以设速或重复制动绕开正功结算，预扣不足时不产生反冲', () => {
    const code = graph(`spell NoCredit(target: Entity) {
      set_velocity(target, vec3(48, 0, 0));
      set_velocity(target, vec3(0, 0, 0));
      set_velocity(target, vec3(48, 0, 0));
    }`)
    const crate = field.frame.bodies[0].handle
    const vm = createVM(code, host, { mana: 144 })
    vm.start(crate)
    vm.tick()
    expect(vm.inspect()).toMatchObject({ trap: { code: 'MANA_LIMIT' }, mana: 68 })
    const observer = field.openCast(context(2))
    expect((observer.call('velocity_of', [crate]) as Vec3).x).toBe(0)
    expect(kicks.map(v => v.x)).toEqual([-48, 48])
  })

  it('跨施法合力须预付共同做功，超出限速后不能免费补回空阻损失', () => {
    const crate = field.frame.bodies[0].handle
    const seal = field.openCast(context(2, true))
    const push = vec3(300, 0, 0)
    let mp = host.quoteMana!('apply_force', crate, push)
    host.call('apply_force', [crate, push])
    mp += seal.quoteMana!('apply_force', crate, push)
    seal.call('apply_force', [crate, push])
    const done = field.step().magic!.physics!
    expect(mp).toBe(4)
    expect(done.workJ).toBeCloseTo(50)
    expect(done.workJ + done.recoilJ).toBeLessThanOrEqual(mp * 16)

    const cube = summon('Cube')
    host.call('set_velocity', [cube, vec3(48, 0, 0)])
    const before = host.magic!.physics!
    const boost = vec3(600, 0, 0)
    const paid = host.quoteMana!('apply_force', cube, boost)
    host.call('apply_force', [cube, boost])
    field.step()
    const after = host.magic!.physics!
    expect(after.workJ + after.recoilJ - before.workJ - before.recoilJ).toBeLessThanOrEqual(paid * 16 + 1e-5)
    expect(velocity(cube).x).toBeLessThan(36)
  })

  it('反向设速时为角色获得的动能付费，光场的初始储备也会耗尽', () => {
    const crate = field.frame.bodies[0].handle
    const seal = field.openCast(context(2, true))
    seal.call('set_velocity', [crate, vec3(48, 0, 0)])
    const reverse = vec3(-48, 0, 0)
    expect(host.quoteMana!('set_velocity', crate, reverse)).toBe(5)
    host.call('set_velocity', [crate, reverse])
    expect(host.magic!.physics!.recoilJ).toBeCloseTo(96 ** 2 / 140)
    const orb = host.call('summon', ['Light', origin]) as EntityHandle
    let paid = 0
    for (let i = 0; i < 4; i++) for (const v of [reverse, vec3(0, 0, 0)]) {
      paid += host.quoteMana!('set_velocity', orb, v)
      host.call('set_velocity', [orb, v])
    }
    expect(paid * 16 + 128).toBeGreaterThanOrEqual(4 * 288)
  })

  it('过短绳索不能瞬移货物，分离接触不产生直击伤害', () => {
    const crate = field.frame.bodies[0].handle
    const rock = summon('Stone', vec3(0, .42, -3.28))
    expect(() => host.call('attach_constraint', [rock, crate, .05])).toThrow(/中心间距/)
    host.call('set_velocity', [rock, vec3(0, 0, 48)])
    const frame = field.step()
    const contact = frame.collisions.find(e => e.entity.id === rock.id && e.other.id === crate.id)
    expect(contact?.speed).toBe(0)
    expect(host.call('damage_of', [crate])).toBe(0)
  })

  it('重力控制持续付费，法力耗尽时解除，物体恢复自然重力', () => {
    const code = graph(`spell FloatBox(target: Entity) {
      set_gravity(target, -1);
      wait_ticks(5);
    }`)
    const vm = createVM(code, host, { mana: 2 })
    const target = field.frame.bodies[0].handle
    vm.start(target)
    for (let i = 0; i < 2; i++) {
      vm.tick(field.frame.collisions)
      field.step()
      expect(vm.inspect().mana).toBe(1 - i)
    }
    const up = velocity(target).y
    expect(up).toBeGreaterThan(.3)
    vm.tick()
    expect(vm.inspect().trap?.code).toBe('MANA_LIMIT')
    expect(field.step().bodies[0].velocity.y).toBeLessThan(up - .15)
  })

  it('没有余热就没有喷气，回收一次后的靶和空气动能增量受同一份热量约束', () => {
    const target = field.frame.bodies[0].handle
    const jet = () => host.call('vent', [target, vec3(0, 0, -1)]) as number
    expect(jet()).toBe(0)
    const p = summon('Plasma', vec3(0, .55, 0))
    host.call('charge', [p, 32n])
    host.call('set_velocity', [p, vec3(0, 0, -45)])
    for (let i = 0; i < 24 && !field.frame.magic!.explosions; i++) field.step()
    const available = host.call('heat_of', [target]) as number
    const start = host.call('kinetic_of', [target]) as number
    expect(() => host.call('vent', [target, vec3(0, 0, 0)])).toThrow(/零向量/)
    expect(host.call('heat_of', [target])).toBe(available)
    const impulse = jet()
    const end = host.call('kinetic_of', [target]) as number
    expect(impulse).toBeGreaterThan(0)
    expect(host.magic!.physics!.exhaust.z).toBeCloseTo(impulse)
    expect(end - start + impulse ** 2 / (2 * .125)).toBeCloseTo(available * .25, 3)
    expect(jet()).toBe(0)
    expect(host.call('heat_of', [target])).toBe(0)
  })
})

describe('亚音速等离子体', () => {
  it('按质量、迎风面积和相对风速平方减速，重力下坠并横漂', () => {
    const p = summon()
    expect(host.call('mass_of', [p])).toBe(.008)
    host.call('set_velocity', [p, vec3(0, 0, -400)])
    expect(velocity(p).z).toBe(-120)
    expect(host.call('kinetic_of', [p])).toBeCloseTo(57.6)
    const drag = () => (host.call('drag_of', [p]) as Vec3).z
    const first = drag()
    expect(first).toBeCloseTo(.5 * 1.225 * .19 * Math.PI * .045 ** 2 * 120 ** 2, 6)
    host.call('set_velocity', [p, vec3(0, 0, -60)])
    expect(drag()).toBeCloseTo(first / 4)
    field.setWind!(vec3(5, 0, 0))
    const wind = host.call('wind_velocity', []) as Vec3
    wind.x = 0
    advance(12)
    const b = field.frame.bodies.at(-1)!
    expect(b.position.x).toBeGreaterThan(.1)
    expect(b.position.y).toBeLessThan(3.9)
    expect(b.velocity.z).toBeGreaterThan(-40)
    expect(b.kineticJ).toBeLessThan(14.4)
    expect(host.magic!.physics!.dragJ).toBeGreaterThan(0)
    expect(() => host.call('set_gravity', [p, 0])).toThrow(/自然重力/)
    expect(() => host.call('orbit', [p, field.frame.bodies[0].handle, 2, 1])).toThrow(/轨道/)
  })

  it('静风下与同速气流中轨迹不同，散热半衰期为 51 步，到期不返还余热', () => {
    const p = summon('Plasma', vec3(0, 35, 0))
    host.call('charge', [p, 32n])
    host.call('set_velocity', [p, vec3(4, 0, 0)])
    expect((host.call('drag_of', [p]) as Vec3).x).toBeLessThan(0)
    field.setWind!(vec3(4, 0, 0))
    expect((host.call('drag_of', [p]) as Vec3).x).toBeCloseTo(0)
    advance(51)
    expect(host.call('heat_of', [p])).toBeCloseTo(256)
    expect(velocity(p).x).toBeCloseTo(4)
    advance(70)
    expect(host.isAlive(p)).toBe(false)
    expect(host.magic!.physics!.dissipatedJ).toBeCloseTo(512)
  })

  it('第一次真实接触产生热和压力，下一帧回收，目标能移动且持续冷却', () => {
    const crate = field.frame.bodies[0].handle
    const p = summon('Plasma', vec3(0, .55, 0))
    host.call('charge', [p, 32n])
    host.call('set_velocity', [p, vec3(0, 0, -45)])
    for (let i = 0; i < 24 && !field.frame.magic!.explosions; i++) field.step()
    expect(field.frame.magic!.explosions).toBe(1)
    expect(host.call('heat_of', [p])).toBe(0)
    expect(host.call('is_dynamic', [p])).toBe(false)
    const nearby = host.call('query_sphere', [vec3(0, .55, -4), 2]) as { items: EntityHandle[] }
    expect(nearby.items).not.toContainEqual(p)
    expect(() => host.call('charge', [p, 1n])).toThrow(/消散/)
    const heat = host.call('heat_of', [crate]) as number
    expect(heat).toBeGreaterThan(300)
    expect(velocity(crate).z).toBeLessThan(-5)
    const stats = field.frame.magic!.physics!
    expect(stats.pressureJ + stats.deliveredJ + stats.dissipatedJ).toBeCloseTo(512, 7)
    advance(30)
    expect(host.isAlive(p)).toBe(false)
    expect(host.call('heat_of', [crate])).toBeLessThan(heat)
    expect(host.magic!.explosions).toBe(1)
  })

  it('装配预览对三种物质均执行真实程序，横风能改变落点', async () => {
    for (const material of Object.keys(materials) as RecipeKey[]) {
      const r = { ...initialRecipe, material, energy: materials[material].initial }
      const probe = await measure(r)
      expect(probe.mana).toBeGreaterThan(32 + r.charge)
      expect(probe.physics.workJ).toBeCloseTo(r.energy, 3)
      expect(probe.path.length).toBeGreaterThan(2)
      expect(verify(graph(compose(r)))).toEqual([])
    }
    const calm = await measure(initialRecipe)
    const recycled = await measure({ ...initialRecipe, recover: true })
    expect(recycled.physics.ventedJ).toBeGreaterThan(0)
    expect(recycled.physics.ventedJ).toBeCloseTo(calm.physics.deliveredJ)
    expect(recycled.mana).toBe(calm.mana + 4)
    const gale = await measure({ ...initialRecipe, wind: 12 })
    expect(calm.contact).toBe('命中晶体')
    expect(gale.path.at(-1)!.x).toBeGreaterThan(calm.path.at(-1)!.x)
  })
})

type RecipeKey = keyof typeof materials
