import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emit, verify } from '../../src/bytecode'
import { decode, deserialize, encode, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { vec3, type EntityHandle, type HostAPI, type Simulation } from '../../src/contracts'
import { createVM } from '../../src/vm'
import { createFieldWorld, createWorld } from '../../src/world'

let lab: Simulation
beforeEach(async () => { lab = await createWorld() })
afterEach(() => lab.dispose())

function program(body: string) {
  const result = compile(`spell Probe(target: Entity) { ${body} }`)
  expect(result.diagnostics).toEqual([])
  const code = emit(decode(deserialize(serialize(encode(result.ir!)))))
  expect(verify(code)).toEqual([])
  return code
}

function run(body: string, mana = 2048) {
  const code = program(`let orb = summon(Light, vec3(0, 4, 0)); ${body}`)
  const vm = createVM(code, lab, { mana })
  vm.start(lab.focus)
  vm.tick()
  const trace = (name: string) => vm.trace.filter(t => code.instructions[t.pc].name === name)
  return { vm, trace }
}

describe('动量与预扣', () => {
  it.each([[8, 3], [24, 7], [48, 13], [1000, 13]])('Light 初速 %i 的真实指令费用为 %i', (speed, price) => {
    const { vm, trace } = run(`set_velocity(orb, vec3(${speed}, 0, 0));`)
    expect(vm.inspect()).toMatchObject({ status: 'running', mana: 2048 - 32 - price })
    expect(trace('set_velocity')[0].mana).toBe(price)
    expect(vm.profile(trace('set_velocity')[0].nodeId)?.mana).toBe(price)
    const frame = lab.step()
    expect(frame.magic?.launchMana).toBe(price - 1)
    expect(frame.magic?.peakMomentum).toBe(Math.min(speed, 48) / 4)
  })

  it('只有同一召唤物的连续操控才抵扣预付，冲量按实际限速后的合速度计费', () => {
    const { vm, trace } = run(`
      set_velocity(orb, vec3(8, 0, 0));
      set_velocity(orb, vec3(24, 0, 0));
      set_velocity(orb, vec3(0, 24, 0));
      apply_impulse(orb, vec3(0, 200, 0));
      let p = momentum_of(orb);
      let other = summon(Light, vec3(1, 4, 0));
      set_velocity(other, vec3(24, 0, 0));
      apply_impulse(target, vec3(0, 7, 0));
    `)
    expect(vm.inspect().trap).toBeUndefined()
    expect(trace('set_velocity').map(t => t.mana)).toEqual([3, 4, 0, 7])
    expect(trace('apply_impulse').map(t => t.mana)).toEqual([6, 4])
    expect(trace('momentum_of')[0].value).toBe('(0, 12, 0)')
    expect(vm.inspect().mana).toBe(2048 - 64 - 13 - 7 - 4)
  })

  it('不同质量使用各自的动量，转向耗尽预付后恢复基础费用', () => {
    const { vm, trace } = run(`
      let cube = summon(Cube, vec3(2, 4, 0));
      set_velocity(cube, vec3(0, 0, 24));
      for i in 0..8 { set_velocity(orb, vec3(0, 0, 24)); }
      let left = mana_remaining();
    `)
    expect(trace('set_velocity').map(t => t.mana)).toEqual([25, 7, 0, 0, 0, 0, 0, 0, 1])
    // 1 kg wood from the supply plane to y=4 m. Charge once for
    // 1536 J of forming plus mgh, independently of the steering credit.
    const creation = 32 + Math.ceil((1536 + 9.81 * 4) / 16)
    expect(trace('summon').map(t => t.mana)).toEqual([32, creation])
    expect(trace('mana_remaining')[0].value).toBe(String(2048 - 32 - creation - 25 - 8))
    expect(vm.inspect().mana).toBe(2048 - 32 - creation - 25 - 8)
  })

  it('同一步的合力按上限折算，拆分施力或同时设置初速不能绕过预付', () => {
    const { vm, trace } = run(`
      apply_force(orb, vec3(120, 0, 0));
      apply_force(orb, vec3(480, 0, 0));
      apply_force(orb, vec3(800, 0, 0));
      let before = momentum_of(orb);
      set_velocity(orb, vec3(8, 0, 0));
    `)
    expect(trace('apply_force').map(t => t.mana)).toEqual([3, 8, 0])
    expect(trace('momentum_of')[0].value).toBe('(0, 0, 0)')
    expect(trace('set_velocity')[0].mana).toBe(2)
    expect(vm.inspect().mana).toBe(2048 - 32 - 13)
    expect(lab.magic?.peakMomentum).toBe(2)
    expect(lab.step().magic?.peakMomentum).toBeGreaterThan(11)
  })

  it('施力预付不足，指令不会改变余额或作用到物理世界', () => {
    const { vm } = run('apply_force(orb, vec3(600, 0, 0));', 42)
    expect(vm.inspect()).toMatchObject({ trap: { code: 'MANA_LIMIT' }, mana: 10 })
    expect(lab.step().magic?.launchMana).toBe(0)
  })

  it.each(['set_velocity(orb, vec3(48, 0, 0))', 'apply_impulse(orb, vec3(12, 0, 0))', 'charge(orb, 13)'])(
    '%s 的法力少 1 MP 时整条命令未执行', command => {
      const { vm } = run(command + ';', 44)
      expect(vm.inspect()).toMatchObject({ status: 'trapped', mana: 12, trap: { code: 'MANA_LIMIT' } })
      expect(lab.entityCount).toBe(0)
      expect(lab.step()).toMatchObject({ effects: [], magic: { peakMomentum: 0, launchMana: 0, chargedMana: 0 } })
    })
})

describe('注能和权限', () => {
  it('拒绝小数、非正整数、超上限与越权请求', () => {
    expect(compile('spell Invalid(t: Entity) { charge(t, 2.5); }').diagnostics[0]?.code).toBe('E_TYPE')
    const orb = lab.call('summon', ['Light', vec3(0, 3, 0)]) as EntityHandle
    for (const bad of [0n, -1n, 1, 2.5, 1025n, 1n << 512n]) {
      expect(() => lab.call('charge', [orb, bad])).toThrow(/整数|1024/)
    }
    expect(() => lab.call('charge', [lab.focus, 1n])).toThrow(/本次施法/)
    lab.call('charge', [orb, 24n])
    lab.call('charge', [orb, 1000n])
    expect(() => lab.call('charge', [orb, 1n])).toThrow(/1024/)
    expect(lab.call('charge_of', [orb])).toBe(1024n)
    lab.call('destroy', [orb])
    expect(() => lab.call('charge', [orb, 1n])).toThrow(/失效/)
    expect(lab.step().magic).toMatchObject({ chargedMana: 1024, explosions: 0 })
  })

  it('脚本按 Int 实收，失败的追加不会记账', () => {
    const { vm, trace } = run('charge(orb, 24); orb.charge(mana: 1000); let q = charge_of(orb); charge(orb, 1);')
    expect(vm.inspect()).toMatchObject({ status: 'trapped', mana: 2048 - 32 - 1024 })
    expect(trace('charge').map(t => t.mana)).toEqual([24, 1000])
    expect(trace('charge_of')[0]?.value).toBe('1024')
    expect(lab.step().magic?.chargedMana).toBe(1024)
  })

  it.each(['0', '-1', '1025', '9007199254740993'])('非法注能 %s 不扣 MP、不留下储量', amount => {
    const { vm } = run(`charge(orb, ${amount});`)
    expect(vm.inspect()).toMatchObject({ status: 'trapped', trap: { code: 'HOST_ERROR' }, mana: 2048 - 32 })
    expect(lab.step().magic?.chargedMana).toBe(0)
  })
})

const origin = vec3(0, 2, 3)
const target = (x: number, z: number) => ({ role: 'fixed' as const, shape: 'Cube' as const, position: vec3(x, 2, z) })
const context = (id: number) => ({ id, origin, aim: vec3(0, 2, 0), ground: false, caster: () => origin })
const summon = (host: HostAPI) => host.call('summon', ['Light', origin]) as EntityHandle

async function shoot(speed: number, charge = 0) {
  const field = await createFieldWorld({
    obstacles: [], props: [target(0, 0), target(2, 0.65), target(-3, 0.65), target(6, 0.65)],
  })
  try {
    const host = field.openCast(context(1))
    const code = program(`
      let orb = summon(Light, cast_origin());
      if ${charge} > 0 { charge(orb, ${charge}); }
      set_velocity(orb, vec3(0, 0, -${speed}));
      orb.on_collision(|e| {
        if damage_of(target) > 0.0 && charge_of(e.entity) == 0 {
          emit_particles(e.point, color(1, 0, 0), 13);
        }
        destroy(e.entity);
      });
    `)
    const vm = createVM(code, host)
    vm.start(field.frame.bodies[0].handle)
    for (let i = 0; i < 60 && !field.frame.collisions.length; i++) {
      vm.tick(field.frame.collisions)
      field.step()
    }
    const impact = field.frame
    expect(impact.collisions).toHaveLength(2)
    expect(impact.bodies.at(-1)?.charge).toBe(0)
    const damage = impact.bodies.slice(0, 4).map(b => b.damage!)
    expect(impact.magic?.totalDamage).toBeCloseTo(damage.reduce((a, b) => a + b))
    expect(host.magic).toEqual(impact.magic)
    vm.tick(impact.collisions)
    const next = field.step()
    expect(next.effects.find(e => e.type === 'particles')?.strength).toBe(13)
    expect(next.effects.some(e => e.type === 'explosion')).toBe(false)
    expect(next.magic).toEqual(impact.magic)
    expect(vm.status).toBe('completed')
    return { damage, impact }
  } finally { field.dispose() }
}

describe('真实接触、伤害与回调', () => {
  it('直击随法向速度增强，只有注能才有范围伤害，实际接触后仍能在回调读到结果', async () => {
    const slow = await shoot(8)
    const fast = await shoot(24)
    const small = await shoot(24, 64)
    const large = await shoot(24, 256)
    expect(slow.damage[0]).toBeGreaterThan(0)
    expect(fast.damage[0]).toBeGreaterThan(slow.damage[0])
    expect(fast.damage[0]).toBeCloseTo(0.25 * fast.impact.collisions[0].speed ** 2 / 8)
    expect(fast.damage.slice(1)).toEqual([0, 0, 0])
    expect(fast.impact.magic?.explosions).toBe(0)
    expect(small.damage[0]).toBeGreaterThan(fast.damage[0])
    expect(large.damage[0]).toBeGreaterThan(small.damage[0])
    expect(large.damage[1]).toBeGreaterThan(small.damage[1])
    expect(small.damage[1]).toBeGreaterThan(small.damage[2])
    expect(small.damage[2]).toBeGreaterThan(0)
    expect(large.damage[3]).toBe(0)
    expect(large.impact.effects.filter(e => e.type === 'explosion')).toMatchObject([
      { radius: 5, strength: 256, castId: 1, position: large.impact.collisions[0].point },
    ])
  })

  it('反弹后不会重复释放，重新注能才有下一次爆炸', async () => {
    const field = await createFieldWorld({ obstacles: [], props: [target(0, 0), target(0, 6)] })
    try {
      const host = field.openCast(context(1))
      const orb = summon(host)
      for (const [z, charge, total] of [[-24, 64, 1], [24, 0, 1], [-24, 16, 2]]) {
        if (charge) host.call('charge', [orb, BigInt(charge)])
        host.call('set_velocity', [orb, vec3(0, 0, z)])
        for (let i = 0; i < 30; i++) if (field.step().collisions.length) break
        expect(field.frame.collisions).toHaveLength(2)
        expect(field.frame.effects.filter(e => e.type === 'explosion')).toHaveLength(charge ? 1 : 0)
        expect(field.frame.magic?.explosions).toBe(total)
        expect(host.call('charge_of', [orb])).toBe(0n)
      }
    } finally { field.dispose() }
  })

  it('同场施法独立计费与归属，越权注能、清理、重置均不会把储量转给别的实体', async () => {
    const field = await createFieldWorld({ obstacles: [], props: [target(0, 0)] })
    try {
      const a = field.openCast(context(1)), b = field.openCast(context(2))
      const orb = summon(a)
      a.call('charge', [orb, 64n])
      a.call('set_velocity', [orb, vec3(0, 0, -24)])
      expect(() => b.call('charge', [orb, 1n])).toThrow(/本次施法/)
      expect(a.call('charge_of', [orb])).toBe(64n)
      const other = summon(b)
      b.call('charge', [other, 128n])
      b.call('set_velocity', [other, vec3(0, 0, -24)])
      expect(a.magic?.launchMana).toBe(6)
      expect(b.magic?.launchMana).toBe(6)
      field.step()
      b.clearCast()
      expect(a.isAlive(other)).toBe(false)
      const retry = field.openCast(context(2))
      const vm = createVM(program('charge(target, 3);'), retry)
      vm.start(orb)
      vm.tick()
      expect(vm.inspect()).toMatchObject({ status: 'trapped', trap: { code: 'HOST_ERROR' }, mana: vm.budget.mana })
      for (let i = 0; i < 15; i++) field.step()
      expect(a.magic?.totalDamage).toBeGreaterThan(0)
      expect(b.magic).toMatchObject({ explosions: 0, totalDamage: 0 })
      expect(field.frame.magic).toMatchObject({ totalDamage: a.magic!.totalDamage, explosions: 1, chargedMana: 192 })
      const previous = field.frame
      field.reset()
      expect(a.isAlive(orb)).toBe(false)
      expect(field.frame.magic).toEqual({
        peakMomentum: 0, launchMana: 0, chargedMana: 0, explosions: 0, totalDamage: 0, lastRadius: 0,
      })
      expect(field.frame.bodies[0].damage).toBe(0)
      expect(previous.bodies[0].damage).toBeGreaterThan(0)
    } finally { field.dispose() }
  })

  it('回调达到 256 条时，后到的真实地面接触仍能释放注能', async () => {
    const field = await createFieldWorld({ props: [], obstacles: [] })
    try {
      const host = field.openCast(context(1))
      for (let i = 0; i < 260; i++) {
        const orb = host.call('summon', ['Light', vec3(i % 20, 0.14, Math.floor(i / 20))]) as EntityHandle
        if (i === 259) host.call('charge', [orb, 1n])
      }
      const frame = field.step()
      expect(frame.collisions).toHaveLength(256)
      expect(frame.droppedCollisions).toBe(4)
      expect(frame.magic).toMatchObject({ explosions: 1, lastRadius: 1.25, totalDamage: 0 })
      expect(frame.bodies.at(-1)?.charge).toBe(0)
    } finally { field.dispose() }
  })
})
