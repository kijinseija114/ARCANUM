import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3, type BodyKind, type EntityHandle, type Vec3 } from '../../src/contracts'
import { Character } from '../../src/field/character'
import { defaultLoadout, type Loadout } from '../../src/field/equipment'
import { Expedition, type Presentation } from '../../src/field/expedition'
import type { Inscription } from '../../src/field/grimoire'
import { freeIndex } from '../../src/field/journey'
import { terrain } from '../../src/field/motion'
import { fieldSpells } from '../../src/field/spells'
import { createFieldWorld, type FieldOptions } from '../../src/world'

const view: Presentation = {
  pose: p => vec3(p.x + .61, (p.y ?? 0) + 1.72, p.z - .53),
  release() {}, tick() {}, reset() {},
}
const empty: FieldOptions = { props: [], obstacles: [] }
const origin = vec3(0, 1, 4)
const incoming = vec3(0, 0, 24)
const plate: Loadout = { ...defaultLoadout, body: 'plate' }
const armored: Loadout = { ...plate, head: 'helm' }
let game: Expedition
afterEach(() => game?.dispose())

function inscription(source: string) {
  const { program, diagnostics } = assemble(compile(source))
  expect(diagnostics.filter(d => d.severity === 'error')).toEqual([])
  return { ...fieldSpells[0], source, program, name: program!.name, mana: program!.code.mana }
}

async function enter(loadout = defaultLoadout, options = empty, book: Inscription[] = [], area = terrain([])) {
  const field = await createFieldWorld(options)
  game = new Expedition(field, freeIndex, book, view, 0, loadout, area)
}

function launch(id: number, position: Vec3, velocity: Vec3, charge = 0, shape: BodyKind = 'Light') {
  const host = game.world.openCast({ id, origin: position, aim: game.actor.position,
    caster: () => game.actor.position, ground: false })
  const orb = host.call('summon', [shape, position]) as EntityHandle
  if (charge) host.call('charge', [orb, BigInt(charge)])
  host.call('set_velocity', [orb, velocity])
  return { host, orb }
}

function advance(ticks: number) {
  for (let i = 0; i < ticks; i++) game.step()
}

function untilHit() {
  const before = game.health
  for (let i = 0; i < 45 && game.health === before; i++) game.step()
  expect(game.health).toBeLessThan(before)
  return game.frame
}

describe('角色与魔法接触', () => {
  it.each([
    { kit: defaultLoadout, loss: 18 }, { kit: plate, loss: 10 }, { kit: armored, loss: 9 },
  ])('真实光球直击按 $kit.body 和 $kit.head 结算一次，损失 $loss 点生命', async ({ kit, loss }) => {
    await enter(kit)
    const { host, orb } = launch(1, origin, incoming)
    const frame = untilHit()
    expect(frame.collisions).toHaveLength(1)
    const [event] = frame.collisions
    expect(event.entity).toEqual(orb)
    expect(host.call('is_dynamic', [event.other])).toBe(false)
    expect(host.call('damage_of', [event.other])).toBe(loss)
    expect(() => host.call('attach_constraint', [orb, event.other, 2])).toThrow()
    expect(frame.bodies.map(b => b.handle)).toEqual([orb])
    expect(game.world.entityCount).toBe(1)
    expect(Math.ceil(.25 * event.speed ** 2 / 8 * 100 / (100 + game.stats.defense))).toBe(loss)
    advance(18)
    expect(game.health).toBe(game.stats.maxHealth - loss)
    expect(host.magic).toMatchObject({ totalDamage: loss, explosions: 0 })
    expect(game.notice?.message).toContain('直击')
    if (kit === plate) expect(game.notice?.message).toContain('防御减免 8')
  })

  it.each([
    { kit: defaultLoadout, loss: 16 }, { kit: plate, loss: 9 }, { kit: armored, loss: 8 },
  ])('地面爆炸按角色表面距离衰减，再按 $kit.body 和 $kit.head 减伤，远处无伤', async ({ kit, loss }) => {
    await enter(kit)
    const close = launch(1, vec3(1.8, 1, 6), vec3(0, -24, 0), 64)
    const far = launch(2, vec3(4, 1, 6), vec3(0, -24, 0), 64)
    advance(12)
    expect(close.host.magic).toMatchObject({ explosions: 1, totalDamage: loss })
    expect(far.host.magic).toMatchObject({ explosions: 1, totalDamage: 0 })
    expect(game.health).toBe(game.stats.maxHealth - loss)
    expect(game.notice?.message).toContain('爆炸')
  })

  it('注能直击只引爆一次，先合并两种伤害再取整，附近靶标独立承受溅射', async () => {
    await enter(plate, { ...empty, props: [{ role: 'fixed', shape: 'Cube', position: vec3(1.65, 1, 5.68) }] })
    const { host, orb } = launch(1, origin, incoming, 15)
    const frame = untilHit()
    expect(frame.effects.filter(e => e.type === 'explosion')).toMatchObject([
      { strength: 15, castId: 1, position: frame.collisions[0].point },
    ])
    expect(host.call('charge_of', [orb])).toBe(0n)
    expect(game.health).toBe(86)
    expect(game.notice?.message).toContain('直击与爆炸')
    const target = frame.bodies[0]
    expect(target.damage).toBeGreaterThan(0)
    expect(host.magic?.totalDamage).toBeCloseTo(14 + target.damage!)
    advance(30)
    expect(game.frame.magic).toEqual(frame.magic)
    expect(game.health).toBe(86)
  })

  it('在身体内生成时允许离开，返回后能直击，不会因出生重叠提前引爆', async () => {
    await enter()
    const { host, orb } = launch(1, vec3(0, 1, 6), incoming, 64)
    advance(5)
    expect(game.health).toBe(100)
    expect(host.call('charge_of', [orb])).toBe(64n)
    host.call('set_velocity', [orb, vec3(0, 0, -24)])
    untilHit()
    expect(host.magic).toMatchObject({ explosions: 1, totalDamage: 50 })
    expect(game.health).toBe(50)
  })

  it('角色随地势与移动更新，头顶掠过和已离开的旧位置都不中招', async () => {
    await enter(defaultLoadout, empty, [], terrain([], () => 3))
    game.step()
    launch(1, vec3(0, 5.5, 4), incoming)
    launch(2, vec3(0, 4, 1), vec3(0, 0, 12))
    for (let i = 0; i < 30; i++) game.step({ right: 1, forward: 0, run: true })
    advance(30)
    expect(game.health).toBe(100)
    const p = game.actor.position
    expect(p.x).toBeGreaterThan(3)
    launch(3, vec3(p.x, p.y + 1, p.z - 2), incoming)
    untilHit()
    expect(game.health).toBe(82)
  })

  it('同一步的两次施法独立减伤，反馈汇总实际损失', async () => {
    await enter(plate)
    const a = launch(1, origin, incoming)
    const b = launch(2, vec3(0, 1, 8), vec3(0, 0, -24))
    untilHit()
    expect([a.host.magic?.totalDamage, b.host.magic?.totalDamage]).toEqual([10, 10])
    expect(game.frame.magic?.totalDamage).toBe(20)
    expect(game.health).toBe(80)
    expect(game.notice?.message).toContain('生命 −20 · 防御减免 16')
  })

  it('角色接触进入真实 VM 回调，读取实际承伤，销毁光球后保留结算', async () => {
    const spell = inscription(`spell ReturnLight() {
      mana_limit(1024);
      let orb = summon(Light, caster_position() + vec3(0, 1, -2));
      charge(orb, 64);
      set_velocity(orb, vec3(0, 0, 24));
      orb.on_collision(|e| {
        if damage_of(e.other) == 28.0 && charge_of(e.entity) == 0 {
          emit_particles(e.point, color(1, 0, 0), 13);
        }
        destroy(e.entity);
      });
    }`)
    await enter(plate, empty, [spell])
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    const hit = untilHit()
    expect(hit.magic).toMatchObject({ explosions: 1, totalDamage: 28 })
    game.step()
    expect(game.frame.effects).toContainEqual(expect.objectContaining({ type: 'particles', strength: 13 }))
    expect(game.active).toHaveLength(0)
    expect(game.world.entityCount).toBe(0)
    expect(game.health).toBe(72)
    expect(game.frame.magic).toEqual(hit.magic)
  })

  it('致命爆炸按剩余生命记账，倒地时取消动作和排队，继续受击不推迟恢复', async () => {
    await enter(defaultLoadout, empty, [inscription(fieldSpells[0].source)])
    const aim = game.autoAim(0, false)
    expect(game.cast(false, aim)).toBe(true)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
    launch(10, vec3(1, 1, 6), vec3(0, -24, 0), 1024)
    const frame = untilHit()
    expect(frame.magic?.totalDamage).toBe(100)
    expect(game.recovering).toBe(true)
    expect(game.gesture).toBeUndefined()
    expect(game.cast(false, aim)).toBe(false)
    advance(100)
    // 第一次爆炸已把角色推离原点，在新位置复测倒地期间的直击。
    const { x, y, z } = game.actor.position
    expect(x).toBeLessThan(0)
    const later = launch(11, vec3(x, y + 1, z - 2), incoming, 64)
    advance(80)
    expect(game.health).toBe(0)
    expect(later.host.magic).toMatchObject({ explosions: 1, totalDamage: 0 })
    advance(1 + 23 * 6)
    expect(game.health).toBe(24)
    expect(game.cast(false, aim)).toBe(false)
    advance(6)
    expect(game.health).toBe(25)
    expect(game.spent).toBe(0)
    expect(game.recovering).toBe(false)
    expect(game.cast(false, aim)).toBe(true)
  })

  it('奔跑时以出手瞬间的位置判定贴身生成，光球可从身边离开', async () => {
    const held = inscription(`spell Carry() {
      mana_limit(1024);
      let orb = summon(Light, caster_position() + vec3(0.42, 1, 0));
      charge(orb, 64);
      wait_ticks(12);
      destroy(orb);
    }`)
    await enter(defaultLoadout, empty, [held])
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    for (let i = 0; i < 30; i++) game.step({ right: 1, forward: 0, run: true })
    expect(game.frame.magic?.explosions).toBe(0)
    expect(game.health).toBe(100)
  })

  it('出生重叠保护不抵消身下真实的触地爆炸', async () => {
    await enter()
    const { host } = launch(1, vec3(0, .14, 6), vec3(0, -1, 0), 64)
    const frame = untilHit()
    expect(frame.collisions[0].other.id).toBe(0)
    expect(game.notice?.message).toContain('范围爆炸')
    expect(host.magic).toMatchObject({ explosions: 1, totalDamage: 32 })
  })

  it.each([24, 48])('高速光球以 %i m/s 射向高度场时在地表引爆一次，护甲减免溅射', async speed => {
    // A one-metre drop can straddle the entire triangle surface in one step.
    await enter(plate, { ...empty, elevation: new Float32Array(181 ** 2) })
    const { host } = launch(1, vec3(1.8, 1, 6), vec3(0, -speed, 0), 64)
    const frame = untilHit()
    const explosion = frame.effects.find(e => e.type === 'explosion')
    expect(explosion?.position.y).toBeCloseTo(0, 2)
    expect(frame.collisions[0].other.id).toBe(0)
    expect(game.health).toBe(91)
    advance(20)
    expect(host.magic).toMatchObject({ explosions: 1, totalDamage: 9 })
  })

  it('掠过坡面的注能球不会提前爆炸，真正撞坡后按三维距离结算', async () => {
    const elevation = Float32Array.from({ length: 181 ** 2 }, (_, i) => (Math.floor(i / 181) - 90) / 8)
    await enter(defaultLoadout, { ...empty, elevation }, [], terrain([], x => x / 4))
    const { host, orb } = launch(1, vec3(1.8, .85, 3.6), vec3(0, 0, 48), 64)
    advance(3)
    expect(host.magic).toMatchObject({ explosions: 0, totalDamage: 0 })
    expect(host.call('charge_of', [orb])).toBe(64n)
    host.call('set_velocity', [orb, vec3(0, -48, 0)])
    const frame = untilHit()
    const { position: p } = frame.effects.find(e => e.type === 'explosion')!
    expect(p.y).toBeCloseTo(p.x / 4, 2)
    const distance = Math.hypot(p.x, p.z - 6) - .32
    expect(game.health).toBe(100 - Math.ceil(32 * (1 - distance / 3)))
  })

  it.each([
    ['Light', .25, 48], ['Shard', .35, 36], ['Stone', 1.4, 16], ['Cube', 1, 16], ['Crystal', 1, 16],
  ] as const)('%s 直接命中采用真实质量与碰撞法向速度', async (shape, mass, speed) => {
    await enter(plate)
    const { host, orb } = launch(1, origin, vec3(0, 0, speed), 0, shape)
    const [event] = untilHit().collisions
    expect(event.entity).toEqual(orb)
    const loss = Math.ceil(mass * event.speed ** 2 / 8 * 100 / 180)
    expect(game.health).toBe(100 - loss)
    expect(host.magic?.totalDamage).toBe(loss)
  })

  it('墙面挡住直击、热量和冲击波，即使胶囊表面处于爆炸半径内', async () => {
    await enter(defaultLoadout, {
      props: [], obstacles: [{ x: 0, z: 3, halfX: 1, halfZ: .15, height: 2 }],
    })
    const first = launch(1, vec3(0, 1, 1), incoming)
    advance(10)
    expect(game.health).toBe(100)
    first.host.clearCast()
    launch(2, vec3(0, 1, 1), incoming, 64)
    for (let i = 0; i < 20 && !game.frame.magic?.explosions; i++) game.step()
    const frame = game.frame
    const explosion = frame.effects.find(e => e.type === 'explosion')!
    const distance = game.actor.position.z - explosion.position.z
    expect(distance).toBeGreaterThan(3)
    expect(distance - .32).toBeLessThan(explosion.radius!)
    expect(frame.magic?.physics?.pressureJ).toBe(0)
    expect(game.health).toBe(100)
  })

  it('碰撞回调已满时仍结算附近的爆炸，清理后无残余伤害', async () => {
    await enter()
    const host = game.world.openCast({ id: 1, origin, aim: origin, caster: () => game.actor.position, ground: true })
    for (let i = 0; i < 256; i++) host.call('summon', ['Light', vec3(i % 16, .14, -Math.floor(i / 16))])
    const shot = launch(2, vec3(1.8, .14, 6), vec3(0, -1, 0), 64)
    const frame = untilHit()
    expect(frame.collisions).toHaveLength(256)
    expect(frame.droppedCollisions).toBe(1)
    expect(shot.host.magic).toMatchObject({ explosions: 1, totalDamage: 16 })
    expect(game.health).toBe(84)
    host.clearCast()
    shot.host.clearCast()
    advance(6)
    expect(game.health).toBe(84)
    expect(game.frame.bodies).toHaveLength(0)
  })

  it('重置后仅保留角色绑定，失效召唤物、旧句柄与伤害统计均不复用', async () => {
    await enter()
    const first = launch(1, origin, incoming)
    const old = untilHit().collisions[0].other
    launch(2, vec3(0, 1, 6), incoming, 128)
    game.world.reset()
    expect(game.frame.magic).toMatchObject({ explosions: 0, totalDamage: 0 })
    expect(first.host.isAlive(old)).toBe(false)
    const second = launch(1, origin, incoming)
    const current = untilHit().collisions[0].other
    expect(second.host.isAlive(old)).toBe(false)
    expect(second.host.call('damage_of', [current])).toBe(18)
    expect(game.health).toBe(64)
  })

  it.each([
    { kit: defaultLoadout, direct: 18, blast: 16 }, { kit: plate, direct: 10, blast: 9 },
    { kit: armored, direct: 9, blast: 8 },
  ])('护甲试验法术的两种施放方式与配装表一致 · $kit.body / $kit.head', async ({ kit, direct, blast }) => {
    const example = readFileSync(new URL('../../docs/examples/WardTrial.arc', import.meta.url), 'utf8')
    await enter(kit, empty, [inscription(example)])
    expect(game.cast(false, game.autoAim(0, false))).toBe(true)
    advance(65)
    expect(game.health).toBe(game.stats.maxHealth - direct)
    expect(game.cast(true, game.autoAim(0, true))).toBe(true)
    advance(65)
    expect(game.health).toBe(game.stats.maxHealth - direct - blast)
    expect(game.frame.magic).toMatchObject({ explosions: 1, totalDamage: direct + blast })
    expect(game.world.entityCount).toBe(0)
  })

  it('零值、负值和非法伤害不会改变生命', () => {
    const hero = new Character(defaultLoadout)
    for (const value of [0, -1, NaN, Infinity]) expect(hero.hurt(value)).toBe(0)
    expect(hero.health).toBe(100)
  })

  it('倒下的建筑造成实物撞击，按防御减伤并与法术直击区分',()=>{
    const hero=new Character(defaultLoadout)
    expect(hero.impact(10,0,'debris')).toBeGreaterThan(0)
    expect(hero.magicHit).toMatchObject({debris:true,direct:false,blast:false})
  })

  it('致命一击的防御减免不含超出剩余生命的部分', () => {
    const hero = new Character(plate)
    expect(hero.hurtMagic(18, 180)).toBe(100)
    expect(hero.magicHit).toMatchObject({ loss: 100, blocked: 88 })
    expect(hero.hurtMagic(10, 20)).toBe(0)
    expect(hero.magicHit).toMatchObject({ loss: 100, blocked: 88 })
  })
})
