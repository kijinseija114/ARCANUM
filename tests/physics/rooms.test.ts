import { afterEach, describe, expect, it } from 'vitest'
import { vec3, type AirFrame, type Vec3, type WorldFrame } from '../../src/contracts'
import { bathhouse } from '../../src/field/objectives/airplay'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { loadRegion } from '../../src/field/regions'
import { createFieldWorld, type FieldOptions, type FieldWorld } from '../../src/world'
import { Rooms } from '../../src/world/rooms'
import { Atmosphere } from '../../src/world/atmosphere'
import type { Body } from '../../src/world/arena'
import { emptyMatter } from '../../src/world/thermal'
import { compile } from '../../src/compiler'
import { emit } from '../../src/bytecode'
import { createVM } from '../../src/vm'

type Box = FieldOptions['obstacles'][number]
const worlds: FieldWorld[] = []
afterEach(() => { for (const w of worlds.splice(0)) w.dispose() })
const still = vec3(0,0,0), inside = vec3(0,1,-1), win = vec3(.75,1.32,.14)
const sealed = bathhouse.map(b => ({ ...b, open: false, strengthPa: 5e6 }))
const water = { role: 'test', shape: 'Ice', position: vec3(-.65,.22,-1.6), heatJ: 490000 } as const
const vol = (cell: AirFrame) => 8*cell.half.x*cell.half.y*cell.half.z
const total = (f: WorldFrame) => f.air!.reduce((v,c) => v + vol(c), 0)
const gauge = (f: WorldFrame) => f.air!.reduce((v,c) => v + vol(c)*(c.pressurePa-101325), 0) / total(f)
const vapor = (f: WorldFrame) => f.air!.reduce((v,c) => v + c.steamKg, 0)
function balance(f: WorldFrame) {
  const s = f.matter!
  expect(vapor(f)+s.escapedSteamKg+s.condensateKg).toBeCloseTo(s.evaporatedKg, 8)
  const liquid = f.bodies.filter(b => b.material === 'Ice')
  expect(s.evaporatedKg+liquid.reduce((sum,b) => sum+b.massKg!,0)).toBeCloseTo(.25, 6)
  expect(s.gasJ + s.gasWorkJ + s.ambientJ + s.condensateKg*438600 - s.impactJ
    + f.bodies.reduce((sum,b) => sum+b.thermalJ!,0)).toBeCloseTo(water.heatJ, 3)
}
async function fixture(obstacles: readonly Box[], props: FieldOptions['props'] = [], origin = inside) {
  const w = await createFieldWorld({ obstacles, props })
  worlds.push(w)
  const host = w.openCast({ id: 1, origin, aim: origin, ground: true, caster: () => origin })
  function advance(n: number) {
    for (let i=0; i<n; i++) w.step()
    return w.frame
  }
  return { w, host, advance }
}

describe('由建筑构件识别封闭体和开口', () => {
  it('没有显式舱室和材质标签也能识别，漏缝或无屋顶时与外界相通', async () => {
    const plain = sealed.map(({ part: _, ...shape }) => shape)
    const full = await fixture(plain)
    const marked = await fixture(plain.map((o,i)=>i===plain.length-1?{...o,part:'roof'}:o))
    expect(marked.host.call('sealed_at',[inside])).toBe(true)
    expect(full.w.frame.chambers).toEqual([])
    expect(full.host.call('sealed_at',[inside])).toBe(true)
    expect(total(full.w.frame)).toBeCloseTo(2.96*2.56*2.4, 7)
    expect(full.host.call('sealed_at',[vec3(0,3,-1)])).toBe(false)
    const gap = await fixture(plain.map((b,i) => i===1 ? {...b, base: .012} : b))
    expect(gap.host.call('sealed_at',[inside])).toBe(false)
    const open = await fixture(plain.slice(0,-1))
    expect(open.host.call('sealed_at',[inside])).toBe(false)
  })

  it('整体旋转后按相同的实际净尺寸封闭，开窗不会把现有气体重置', async () => {
    const yaw = .73, c = Math.cos(yaw), s = Math.sin(yaw)
    const turn = ({x,y,z}: Vec3) => vec3(x*c+z*s, y, z*c-x*s)
    const rotated = sealed.map(b => ({...b, x:b.x*c+b.z*s, z:b.z*c-b.x*s, yaw}))
    const {w,host,advance} = await fixture(rotated, [{...water,position:turn(water.position)}], turn(inside))
    const before = advance(65)
    expect(total(before)).toBeCloseTo(18.18624,6)
    expect(gauge(before)).toBeGreaterThan(1100)
    host.call('set_open',[turn(win),true])
    expect(host.call('sealed_at',[turn(inside)])).toBe(false)
    const next = w.step()
    expect(gauge(next)).toBeGreaterThan(150)
    expect(gauge(next)).toBeLessThan(gauge(before))
    expect(vapor(next)).toBeGreaterThan(.1)
    expect(before.panels!.find(p => p.part==='window')!.open).toBe(false)
    const later = advance(100)
    expect(Math.abs(gauge(later))).toBeLessThan(8)
    balance(later)
    host.call('set_open',[turn(win),false])
    expect(host.call('sealed_at',[turn(inside)])).toBe(true)
  })

  it('室内隔墙两侧独立积压，开内门只在两室间扩散并守恒，破外墙才排向室外', async () => {
    const inner: Box = {x:0, z:-1.2, halfX:.05, halfZ:1.28, height:2.4, part:'door', strengthPa:5e6}
    const left = vec3(-.6,1,-1.2), right = vec3(.6,1,-1.2)
    const { w, host, advance } = await fixture([...sealed,inner], [water], left)
    const isolated = advance(65)
    expect(isolated.air!.filter(c=>c.center.x>0).every(c=>c.steamKg===0)).toBe(true)
    expect(host.call('pressure_at',[right])).toBeCloseTo(101325,4)
    expect(host.call('pressure_at',[left])).toBeGreaterThan(102000)
    expect(() => host.call('breach',[win,500n])).toThrow('遮挡')
    host.call('set_open',[vec3(0,1,-1.2),true])
    expect(host.call('sealed_at',[right])).toBe(true)
    const linked = advance(100)
    expect(linked.air!.some(c=>c.center.x>0 && c.steamKg>1e-6)).toBe(true)
    expect(linked.matter!.escapedSteamKg).toBe(0)
    balance(linked)
    host.call('breach',[win,500n])
    expect(host.call('opening_at',[win])).toBe(true)
    expect(host.call('sealed_at',[left])).toBe(false)
    const exterior = advance(180)
    expect(exterior.matter!.escapedSteamKg).toBeGreaterThan(0)
    expect(gauge(exterior)).toBeLessThan(10)
    balance(exterior)
    w.reset()
    expect(w.frame.panels!.every(p => !p.broken && !p.open)).toBe(true)
    expect(w.frame.air!.every(c => c.steamKg === 0)).toBe(true)
  })

  it('无压差也能扩散，交换时逐项守恒干气、氧气、蒸汽和热量', () => {
    const rooms = new Rooms(sealed)
    const source = rooms.cells[0]
    source.steam = .0001
    source.dry -= source.steam*461.5/287.05
    source.oxygenKg *= .68
    const sums = () => ['dry','oxygenKg','steam','heat'].map(k =>
      rooms.cells.reduce((s,c)=>s+c[k as 'dry'|'oxygenKg'|'steam'|'heat'],0))
    const before = sums()
    const stats = emptyMatter()
    for(let i=0;i<180;i++) rooms.step(still, stats, () => { throw Error('unexpected failure') })
    expect(rooms.cells.filter(c=>c.steam>0).length).toBeGreaterThan(10)
    expect(source.steam).toBeLessThan(.0001)
    expect(stats.escapedSteamKg).toBe(0)
    expect(stats.condensateKg).toBe(0)
    for (const [i,q] of sums().entries()) expect(q).toBeCloseTo(before[i],8)
  })

  it('同源水团跨过门槛时，蒸汽与热量都按质量落入各自所在区域', () => {
    const rooms = new Rooms(bathhouse)
    const gas = new Atmosphere([], rooms)
    const stats = emptyMatter()
    const handle = { kind:'Entity', id:1, generation:1 } as const
    const sample = (z:number, kg:number) => ({
      source:handle, position:vec3(-.75,.05,z), velocity:still, kg,
      temperatureC:100, radius:.035, depth:.05,
    })
    // Fully vaporise this sample. The handle itself lies outside the room.
    const water = { handle, material:'Ice', thermalMass:.25, position:vec3(-.75,.05,.26),
      heat:800000, flowing:true, size:.2 } as Body
    expect(gas.evaporate(water,stats,[],[sample(-.16,.075),sample(.44,.175)])).toBe(true)
    const local = rooms.at(vec3(-.75,.05,-.16))!
    expect(local.steam).toBeCloseTo(.075,10)
    expect(local.heat).toBeCloseTo(240000,6)
    expect(stats.escapedSteamKg).toBeCloseTo(.175,10)
    expect(stats.ambientJ).toBeCloseTo(560000,6)
    expect(water.thermalMass).toBeCloseTo(0,10)
  })

  it('相同窗口在负压时气流朝内，带入新鲜空气，关窗后停止外部补气', () => {
    const rooms = new Rooms(sealed)
    const stats = emptyMatter()
    for (const c of rooms.cells) { c.dry *= .98; c.oxygenKg *= .7 }
    const total = () => rooms.cells.reduce((n,c) => n + c.oxygenKg,0)
    const window = rooms.panelAt(win)!
    window.open = true
    rooms.connect()
    const initial = total()
    rooms.step(still,stats,()=>{ throw Error('unexpected failure') })
    expect(rooms.flowAt(win,still).z).toBeLessThan(-1)
    expect(total()).toBeGreaterThan(initial)
    const replenished = total()
    window.open = false
    rooms.connect()
    for (let i=0;i<20;i++) rooms.step(still,stats,()=>{ throw Error('unexpected failure') })
    expect(total()).toBeCloseTo(replenished,10)
    expect(rooms.snapshot().jets).toHaveLength(0)
  })

  it('蒸汽能冲开薄弱面，气流推动外部物体，实体射线可以穿过破口', async () => {
    const weak = sealed.map(b=>b.part==='window' ? {...b,strengthPa:500} : b)
    const mover = { role:'test',shape:'Shard',position:vec3(.75,1.32,.72) } as const
    const { w, host, advance } = await fixture(weak, [water,mover])
    const target = w.frame.bodies[1].handle
    const ray = () => host.call('raycast',[vec3(.75,1.32,-.2),vec3(0,0,1),4])
    expect(ray()).not.toEqual(target)
    let peak = 0
    for(let i=0;i<30;i++) {
      w.step()
      peak = Math.max(peak,(host.call('air_velocity_at',[win]) as Vec3).z)
    }
    expect(peak).toBeGreaterThan(4)
    expect(w.frame.bodies[1].velocity.z).toBeGreaterThan(.01)
    expect(w.frame.matter!.gasWorkJ).toBeGreaterThan(0)
    expect(w.frame.panels!.filter(p=>p.broken).map(p=>p.part)).toEqual(['window'])
    expect(ray()).toEqual(target)
    expect(host.call('sealed_at',[inside])).toBe(false)
    balance(advance(40))
  })

  it('破坏功先预扣，差 1 MP 不削弱构件，轻击累积到极限才出现开口', async () => {
    const { w, host } = await fixture(sealed,[{...water,heatJ:0}])
    let id = 1
    const hit = (mana: number) => {
      const result = compile('spell Chip(t: Entity) { breach(vec3(0.75,1.32,0.14),40); }')
      expect(result.diagnostics).toEqual([])
      const fresh = w.openCast({id:++id,origin:inside,aim:win,caster:()=>inside,ground:true})
      const vm = createVM(emit(result.ir!),fresh,{mana})
      vm.start(w.frame.bodies[0].handle)
      vm.tick()
      return vm.inspect()
    }
    expect(hit(39)).toMatchObject({ mana:39, trap:{code:'MANA_LIMIT'} })
    const pane = () => w.step().panels!.find(p=>p.part==='window')!
    expect(pane().integrity).toBe(1)
    expect(hit(40).mana).toBe(0)
    expect(pane().integrity).toBeCloseTo(1-640/1080,6)
    expect(host.call('sealed_at',[inside])).toBe(true)
    expect(hit(40).mana).toBe(0)
    expect(pane().broken).toBe(true)
    expect(w.frame.matter!.breachJ).toBe(1280)
    expect(host.call('sealed_at',[inside])).toBe(false)
    expect(() => host.call('breach',[win,1n])).toThrow('空洞')
  })

  it('实心弹碰撞损失的能量可击穿已受损的窗，不调用第二次破坏术', async () => {
    const {w,host,advance} = await fixture(sealed, [
      {role:'test',shape:'Stone',position:vec3(.75,1.32,-1.5)},
    ])
    host.call('breach',[win,60n])
    expect(host.call('sealed_at',[inside])).toBe(true)
    host.call('set_velocity',[w.frame.bodies[0].handle,vec3(0,0,40)])
    const f = advance(8)
    expect(f.panels!.find(p=>p.part==='window')!.broken).toBe(true)
    expect(f.matter!.breachJ).toBe(960)
    expect(f.matter!.impactJ).toBeGreaterThan(0)
    expect(host.call('sealed_at',[inside])).toBe(false)
  })

  it('皇城每个可进入的室内均能识别，殿内柱子和家具不切分空气', async () => {
    const town = await loadRegion('capital')
    for (const door of town.model!.doors!) {
      const { area } = await loadRegion('capital',door.id)
      const options = fieldOptions(chapters[freeIndex],area)
      const rooms = new Rooms(options.obstacles)
      expect(rooms.cells.length, door.id).toBeGreaterThan(0)
      expect(rooms.cells.every(c=>c.sealed), door.id).toBe(true)
      expect(rooms.panels.some(p=>p.box.furnishing), door.id).toBe(false)
      expect(rooms.panels.filter(p=>p.part==='window'), door.id).toHaveLength(2)
    }
  }, 15000)

  it('皇城民居使用同一套可破坏构件，家具与建筑有各自的碰撞', async () => {
    const town = await loadRegion('capital')
    const id = town.model!.doors!.find(d=>d.kind==='home')!.id
    const { area } = await loadRegion('capital',id)
    const options = fieldOptions(chapters[freeIndex],area)
    const { w, host } = await fixture(options.obstacles, [], vec3(0,1,area.room!.halfZ-2))
    expect(host.call('sealed_at',[vec3(0,1,0)])).toBe(true)
    expect(w.frame.panels!.filter(p=>p.part==='window')).toHaveLength(2)
    const door = w.frame.panels!.find(p=>p.part==='door')!
    w.attachCharacter({ feet:()=>vec3(0,0,area.room!.halfZ-1), hurt:()=>0 })
    expect(w.operatePanel?.(door.center)).toBe(true)
    expect(host.call('sealed_at',[vec3(0,1,0)])).toBe(false)
    expect(w.operatePanel?.(door.center)).toBe(true)
    expect(host.call('sealed_at',[vec3(0,1,0)])).toBe(true)
  })
})
