import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { InstancedMesh, Scene, Vector4 } from 'three'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Experiment, type Session } from '../../src/app/experiment'
import { MomentumPanel } from '../../src/app/MomentumPanel'
import { assemble, fromGraph, importCircle, indexProgram } from '../../src/app/program'
import { deserialize, serialize } from '../../src/circle'
import { compile } from '../../src/compiler'
import { BUILTINS, color, vec3, type WorldFrame } from '../../src/contracts'
import { momentumExample } from '../../src/examples'
import { createEffects as createVillageEffects } from '../../src/field/magic/effects'
import { createLighting } from '../../src/field/magic/lighting'
import { builtinHint } from '../../src/ide/reference'
import { createBodies } from '../../src/rendering/bodies'
import { createEffects } from '../../src/rendering/effects'
import { sharedUniforms } from '../../src/rendering/shared'
import { createWorld } from '../../src/world'

function build(source: string) {
  const result = assemble(compile(source))
  expect(result.diagnostics).toEqual([])
  return indexProgram(result.program!)
}

describe('工坊星爆术', () => {
  let lab: Experiment, current: Session
  beforeEach(async () => {
    lab = new Experiment(await createWorld(), {
      sync() {}, render() {}, setCircle() {}, highlight() {}, select() {},
      setMarkers() {}, resetCamera() {}, suspend() {}, dispose() {},
    }, session => { current = session })
  })
  afterEach(() => lab.dispose())

  function cast(program = build(momentumExample.source)) {
    lab.load(program)
    lab.cast()
    for (let i = 0; i < 24 && current.phase === 'running'; i++) lab.animate(.1)
    expect(current.phase).toBe('completed')
    expect(current.runtime.entities).toBe(0)
    return current
  }

  it('源码和独立图都能命中晶体并波及邻近目标，面板显示真实数值，复位后清空', () => {
    const source = build(momentumExample.source)
    const first = cast(source)
    const graph = indexProgram(fromGraph(deserialize(serialize(source.graph))))
    const result = cast(graph)
    expect(result.frame.magic).toEqual(first.frame.magic)
    expect(result.frame.magic).toMatchObject({ chargedMana: 400, explosions: 1, lastRadius: 6 })
    expect(result.peakEntities).toBe(1)
    expect(result.selected.damage).toBeGreaterThan(0)
    const hit = result.frame.bodies.find(b => b.role === 'test' && b.damage)
    expect(hit).toBeDefined()
    const html = renderToStaticMarkup(createElement(MomentumPanel, { session: result }))
    expect(html).toContain(result.frame.magic!.totalDamage.toFixed(2))
    expect(html).toContain(hit!.damage!.toFixed(2))
    expect(html).toContain(String(result.budget.mana - result.runtime.mana))
    expect(result.logs.some(l => l.type === 'world' && l.message.includes('爆炸 1 次'))).toBe(true)
    lab.reset(graph)
    expect(current.peakEntities).toBe(0)
    expect(current.frame.magic).toMatchObject({ totalDamage: 0, chargedMana: 0, explosions: 0 })
    expect(current.frame.bodies.every(b => !b.damage)).toBe(true)
  })

  it('随附的星爆术 SVG 无源码位置，能重现内置示例的指令、耗魔及全部目标承伤', async () => {
    const svg = await readFile(new URL('../../docs/examples/CometBurst.svg', import.meta.url), 'utf8')
    const diagram = indexProgram(importCircle(svg))
    const original = build(momentumExample.source)
    expect(diagram.graph.nodes.every(n => !n.span)).toBe(true)
    expect(diagram.listing).toEqual(original.listing)
    const a = cast(original), b = cast(diagram)
    expect(b.frame.magic).toEqual(a.frame.magic)
    expect(b.runtime.mana).toBe(a.runtime.mana)
    expect(b.frame.bodies.map(t => t.damage)).toEqual(a.frame.bodies.map(t => t.damage))
  })

  it('关闭注能只留下直击，同一光球提速后动量、实际耗魔及直击伤害都增加', () => {
    const plain = momentumExample.source.replace('let energy = 400;', 'let energy = 0;')
    const slow = cast(build(plain.replace('let speed = 24.0;', 'let speed = 8.0;')))
    const fast = cast(build(plain))
    expect(fast.frame.magic).toMatchObject({ chargedMana: 0, explosions: 0 })
    expect(fast.frame.bodies.filter(b => b.damage).map(b => b.role)).toEqual(['focus'])
    expect(fast.frame.magic!.peakMomentum).toBeGreaterThan(slow.frame.magic!.peakMomentum)
    expect(fast.frame.magic!.launchMana).toBeGreaterThan(slow.frame.magic!.launchMana)
    expect(fast.runtime.mana).toBeLessThan(slow.runtime.mana)
    expect(fast.selected.damage).toBeGreaterThan(slow.selected.damage!)
    const charged = cast()
    expect(charged.selected.damage).toBeGreaterThan(fast.selected.damage!)
    expect(fast.runtime.mana - charged.runtime.mana).toBe(400)
  })

  it('负数注能会报错，清理光球且不留下上一轮的爆炸或伤害', () => {
    cast()
    lab.load(build(momentumExample.source.replace('let energy = 400;', 'let energy = -1;')))
    lab.cast()
    expect(current.phase).toBe('trapped')
    expect(current.runtime.entities).toBe(0)
    expect(current.frame.magic).toMatchObject({ explosions: 0, totalDamage: 0, chargedMana: 0 })
  })

  it('界面刷新之间只出现一步的召唤物也计入峰值，旧帧缺少统计时不给出伪读数', () => {
    const result = cast(build(`spell Brief() {
      wait_ticks(2);
      let orb = summon(Light, cast_origin());
      wait_ticks(1);
      destroy(orb);
    }`))
    expect(result.peakEntities).toBe(1)
    const old = { ...result, frame: { ...result.frame, magic: undefined } }
    expect(renderToStaticMarkup(createElement(MomentumPanel, { session: old }))).toContain('还没有动量与伤害记录')
  })
})

it('手册提示注能按输入扣费，显示速度指令的基础价', () => {
  const hint = (name: string) => builtinHint(BUILTINS.find(s => s.name === name)!)
  expect(hint('charge')).not.toContain('0 MP')
  expect(hint('set_velocity')).toContain('基础 1 MP')
  expect(hint('apply_impulse')).toContain('基础 4 MP')
  expect(hint('apply_force')).toContain('基础 1 MP')
})

it('工坊和低画质村庄的光环扩到同一物理半径，重置会清除光环', () => {
  const frame: WorldFrame = { tick: 1, bodies: [], collisions: [], effects: [{
    type: 'explosion', radius: 6, strength: 400, position: vec3(0, 1, 0), color: color(1, .7, .3),
  }] }
  const ring = (scene: Scene) => scene.children.find(o => o instanceof InstancedMesh)!
  const arena = new Scene(), village = new Scene()
  const uniforms = sharedUniforms()
  const bodies = createBodies(new Scene(), uniforms)
  const effects = createEffects(arena, uniforms, new Vector4())
  const light = createLighting(new Scene())
  const low = createVillageEffects(village, true, light)
  effects.sync(frame)
  low.tick(frame, new Map(), 1 / 60)
  uniforms.uTime.value = .5
  effects.upload(bodies.glow, bodies.pool)
  low.upload(.5, 420)
  // The shaders draw their crests at .86 and .87 of the instance radius.
  expect(ring(arena).instanceMatrix.getX(0) * .86).toBeCloseTo(6)
  expect(ring(village).instanceMatrix.getX(0) * .87).toBeCloseTo(6)
  effects.reset()
  effects.upload(bodies.glow, bodies.pool)
  low.reset()
  expect(ring(arena).visible).toBe(false)
  expect(ring(village).visible).toBe(false)
  uniforms.uNoise.value.dispose()
  low.dispose()
  light.dispose()
})
