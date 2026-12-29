import RAPIER from '@dimforge/rapier3d-compat'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { PROPERTIES } from '../../src/contracts/materials'
import { DT, spawn } from '../../src/world/arena'
import { Frost, ICE_DENSITY, SHEET_STRENGTH_PA, iceSupport, iceThickness, type FrostCell } from '../../src/world/frost'
import { phase } from '../../src/world/enthalpy'
import { liquidHeat } from '../../src/world/water-heat'
import type { FloeOutlet, FrostFace } from '../../src/world/floes'
import type { FloeFrame } from '../../src/contracts/world'

beforeAll(async () => { await RAPIER.init() })
const worlds: RAPIER.World[] = []
afterEach(() => { for (const w of worlds.splice(0)) w.free() })

const dx = .08, area = dx ** 2, level = .21, size = .085
const cellKg = level * 1000 * area
const meltJ = liquidHeat(cellKg, 0)
const columnJ = (h: number) => meltJ - area * h * ICE_DENSITY * PROPERTIES.Ice.latent

function bridge(massKg = 1, h = .03, drop = .08, present = (_s: number) => true, rows = 2) {
  const w = new RAPIER.World(vec3(0, -9.81, 0))
  worlds.push(w)
  w.timestep = DT
  w.maxCcdSubsteps = 2
  const cells: FrostCell[] = Array.from({ length: 64 }, (_, i) => {
    const x = i % 8 - 3.5, z = Math.floor(i / 8) - 3.5
    return {
      x: x * dx, z: z * dx, kg: cellKg, level, heatJ: columnJ(Math.abs(z) <= rows / 2 ? h : 0),
      iceM: 0, broken: false, stressPa: 0, loadN: 0,
    }
  })
  const frost = new Frost(w, 8, 8, dx, cells, present)
  const ball = spawn(w, { kind:'Entity', id:1, generation:1 }, 'test', 'Stone',
    vec3(0, level + h * .083 + drop + size, 0), undefined, undefined, { size, massKg })
  let peakPa = 0, peakN = 0, offCentrePa = 0
  const load = () => cells.reduce((n, c) => n + c.loadN, 0)
  function run(steps: number) {
    for (let t = 0; t < steps; t++) {
      frost.prepare()
      const { x, y, z } = ball.rigid.linvel()
      ball.incoming = vec3(x, y, z)
      w.step()
      frost.resolve([ball])
      peakN = Math.max(peakN, load())
      for (const c of cells) {
        peakPa = Math.max(peakPa, c.stressPa)
        if (Math.abs(c.x) > .2 && !c.loadN) offCentrePa = Math.max(offCentrePa, c.stressPa)
      }
    }
    return { peakN, peakPa, offCentrePa, loadN: load(), y:ball.rigid.translation().y }
  }
  return { cells, frost, ball, w, run }
}

describe('水柱局部结冰、承重与断裂', () => {
  it('冻结潜热与既有相变一致，出水厚度来自冰与水的密度差', () => {
    for (const heat of [0, columnJ(.1), columnJ(.012), meltJ, liquidHeat(cellKg, 17)]) {
      const reading = phase({ material: 'Ice', heat, thermalMass: cellKg })
      const h = iceThickness(cellKg, heat, area)
      expect(h * ICE_DENSITY * area).toBeCloseTo(cellKg * (1 - reading.meltFraction), 10)
      const liquidDepth = (cellKg - h * ICE_DENSITY * area) / (1000 * area)
      expect(liquidDepth + h).toBeCloseTo(level + .083 * h, 10)
    }
    expect(iceThickness(0, 0, area)).toBe(0)
    const { cells, frost } = bridge()
    frost.prepare()
    expect(cells.filter(c => c.iceM > .001)).toHaveLength(16)
    cells[26].heatJ = meltJ
    frost.prepare()
    expect(cells[26].iceM).toBe(0)
    expect(cells[27].iceM).toBeCloseTo(.03, 10)
  })

  it('跨壁厚冰承接落球，弯矩传到无直接接触的远端，稳态支反力等于重力', () => {
    const { cells, run } = bridge()
    const result = run(120)
    expect(result.peakN).toBeGreaterThan(65)
    expect(result.offCentrePa).toBeGreaterThan(10000)
    expect(result.peakPa).toBeLessThan(SHEET_STRENGTH_PA)
    expect(result.loadN).toBeCloseTo(9.81, 2)
    expect(result.y).toBeCloseTo(level + .03 * .083 + size, 2)
    expect(cells.some(c => c.broken || c.flooded)).toBe(false)
    expect(cells.every(c => c.iceM >= .001 || (!c.loadN && !c.stressPa))).toBe(true)
  })

  it('接触子步长变化时，静放石块的重量不能随求解次数变化',()=>{
    const {frost,ball,cells,w,run}=bridge()
    expect(run(41).loadN).toBeCloseTo(9.81,3)
    for(const parts of [[.5,.5],[.1,.8,.1],[.001,.999],Array<number>(64).fill(1/64),[.699,.3,.001]]){
      frost.prepare()
      for(const part of parts){
        w.timestep=DT*part
        w.step()
        frost.collect([ball])
      }
      w.timestep=DT
      frost.resolve([ball])
      expect(cells.reduce((n,c)=>n+c.loadN,0)).toBeCloseTo(9.81,3)
      expect(run(1).loadN).toBeCloseTo(9.81,3)
    }
  })

  it('冲击使冰板断裂，未能承担的动量继续向下，碎冰保留原质量与热量', () => {
    const { cells, run, ball } = bridge(8, .03, .25)
    const before = cells.map(c => [c.kg, c.heatJ])
    let failed = false
    for (let step = 0; step < 25; step++) {
      const { peakPa } = run(1)
      if (cells.some(c => c.broken)) {
        expect(peakPa).toBeGreaterThan(SHEET_STRENGTH_PA)
        expect(ball.rigid.linvel().y).toBeLessThan(-.2)
        failed = true
        break
      }
    }
    expect(failed).toBe(true)
    expect(run(24).y).toBeLessThan(level - size)
    expect(cells.map(c => [c.kg, c.heatJ])).toEqual(before)
    expect(cells.some(c => c.broken && c.iceM > 0)).toBe(true)
  })

  it('同样落球在厚、薄和失去一面槽壁时产生不同受力及破裂结果', () => {
    const thick = bridge(), thin = bridge(1, .01)
    let supported = true
    const cantilever = bridge(1, .03, .08, s => s !== 1 || supported)
    cantilever.run(3)
    supported = false
    const a = thick.run(45), b = thin.run(45), c = cantilever.run(42)
    expect(a.peakPa).toBeLessThan(SHEET_STRENGTH_PA)
    expect(b.peakPa).toBeGreaterThan(SHEET_STRENGTH_PA)
    expect(c.peakPa).toBeGreaterThan(SHEET_STRENGTH_PA)
    expect(cantilever.cells.some(tile => tile.broken && tile.x < -.2)).toBe(true)
  })

  it('无壁孤立浮冰超出干舷储备时没顶，完全冻至槽底后能直接支承', () => {
    const island = bridge(1, .03, .001, () => false, 4)
    const grounded = bridge(1, cellKg / (ICE_DENSITY * area), .001, () => false, 4)
    expect(island.run(45).y).toBeLessThan(level - size)
    expect(island.cells.some(c => c.flooded)).toBe(true)
    expect(grounded.run(45).y).toBeGreaterThan(level + size)
    expect(grounded.cells.some(c => c.broken || c.flooded)).toBe(false)
  })

  it('薄板整片碎裂后不自行修复，消融再冻结可复用碰撞体并重新承重', () => {
    const { cells, ball, w, run } = bridge(1, .01, .25)
    // Removing proxies mid-CCD used to abort the next broad phase in WASM.
    expect(run(60).y).toBeLessThan(0)
    const count = w.colliders.len()
    expect(cells.some(c => c.broken)).toBe(true)
    for (const c of cells) c.heatJ = meltJ
    run(2)
    expect(cells.every(c => !c.broken && !c.flooded && !c.iceM)).toBe(true)
    for (const c of cells) if (Math.abs(c.z) < dx) c.heatJ = columnJ(.04)
    ball.rigid.setTranslation(vec3(0, level + .04 * .083 + size + .05, 0), true)
    ball.rigid.setLinvel(vec3(0, 0, 0), true)
    expect(run(180).loadN).toBeCloseTo(9.81, 2)
    expect(w.colliders.len()).toBe(count)
    for (const c of cells) c.heatJ = meltJ
    expect(run(20).y).toBeLessThan(level - size)
  })
})

function walkingSheet(h: number) {
  const physics = new RAPIER.World(vec3(0,-9.81,0))
  worlds.push(physics)
  physics.timestep = DT
  const nx = 6, nz = 14, d = .2, level = .14, kg = d*d*level*1000
  const cells:FrostCell[] = Array.from({length:nx*nz},(_,i) => ({
    x:(i%nx-2.5)*d, z:(Math.floor(i/nx)-6.5)*d, kg, level,
    heatJ:liquidHeat(kg,0) - (Math.abs(i%nx-2.5) < 1 ? h*d*d*917*334000 : 0),
    iceM:0, loadN:0, stressPa:0, broken:false,
  }))
  const frost = new Frost(physics,nx,nz,d,cells)
  const step = (z:number, speed = 0, impactSpeed = 0) => {
    frost.prepare()
    physics.step()
    return frost.resolve([], {x:0, y:level+.083*h, z, speed, impactSpeed, massKg:70})
  }
  const support = (z:number) => iceSupport(cells,d,0,z)
  return { cells, step, support, timestep:physics.timestep }
}

describe('人物足底载荷', () => {
  it('两列厚冰可连续支承行走，脚步在左右相邻格之间转移重量', () => {
    const { cells, step, support } = walkingSheet(.1)
    let minLeft = Infinity, maxLeft = 0
    for (let i=0; i<64; i++) {
      const z = i*2.5*DT - 1.32
      const stance = step(z,2.5)
      expect(stance?.supported).toBe(true)
      expect(support(z)).toBeCloseTo(.1483,6)
      expect(cells.reduce((s,c)=>s+c.loadN,0)).toBeCloseTo(70*9.81,6)
      const left = cells.reduce((s,c)=>s+(c.x < 0 ? c.loadN : 0),0)
      minLeft = Math.min(minLeft,left)
      maxLeft = Math.max(maxLeft,left)
    }
    expect(minLeft).toBeLessThan(30)
    expect(maxLeft).toBeGreaterThan(630)
    expect(cells.some(c=>c.broken || c.flooded)).toBe(false)
  })

  it('相同体重踏破薄冰，支撑查询和碰撞同时失效，离开后不持续施压', () => {
    const { cells, step, support } = walkingSheet(.01)
    const landed = step(0)
    expect(landed?.supported).toBe(false)
    expect(landed?.loadN).toBeCloseTo(686.7)
    expect(cells.some(c=>c.broken)).toBe(true)
    expect(support(0)).toBeUndefined()
    expect(step(0)).toBeUndefined()
    expect(cells.some(c=>c.loadN)).toBe(false)
  })

  it('着陆附加载荷积分等于入射动量，连续站立不重复施加着陆冲量', () => {
    const { step, timestep } = walkingSheet(.14)
    let impulse = 0
    for (let i=0; i<18; i++) {
      const s = step(0,0,.5)
      expect(s?.supported).toBe(true)
      impulse += (s!.loadN - 70*9.81)*timestep
    }
    expect(impulse).toBeCloseTo(35,6)
  })
})

function fragmentChannel(warmC = 0, open = false) {
  const physics = new RAPIER.World(vec3(0,-9.81,0))
  worlds.push(physics)
  const kg = .2*1000*area, solid = ICE_DENSITY*area*.02
  const cells:FrostCell[] = Array.from({length:5},(_,i) => ({
    x:i*dx,z:0,kg,level:.2,iceM:0,loadN:0,stressPa:0,broken:i===1,
    heatJ:i===1 ? liquidHeat(kg,0)-solid*334000 : liquidHeat(kg,warmC),
  }))
  const frost = new Frost(physics,5,1,dx,cells,side=>!open || side!==1)
  const faces = cells.slice(1).map((b,i)=>({a:cells[i],b,speed:1,axis:'x' as const}))
  const step = (n:number, outlet?:FloeOutlet) => {
    for (let i=0;i<n;i++) {
      frost.prepare()
      frost.drift(faces,DT,outlet)
    }
    return frost.snapshotFloes()
  }
  const heat = () => cells.reduce((s,c)=>s+c.heatJ,0)
  return { kg, solid, cells, faces, step, heat }
}

describe('碎冰与水的输运', () => {
  it('碎冰由流动拖曳，等量反冲回写到邻接水面，移动快照相互独立', () => {
    const {kg, solid, faces, step} = fragmentChannel()
    const [p] = step(1)
    expect(p.velocity.x).toBeGreaterThan(0)
    const m = kg - solid*.5
    expect(m*(faces[0].speed+faces[1].speed) + p.kg*p.velocity.x).toBeCloseTo(2*m,10)
    const old = p.position.x
    const [q] = step(15)
    expect(p.position.x).toBe(old)
    expect(q.position.x).toBeGreaterThan(old+dx)
    expect(q.id).toBe(p.id)
    expect(q.kg).toBeCloseTo(solid,10)
    expect(q.heatJ).toBeCloseTo(21000*solid,7)
    expect(q.thickness*Math.PI*q.radius**2*ICE_DENSITY).toBeCloseTo(solid,10)
  })

  it('跨格置换保持水柱总质量和焓，暖水逐渐熔化碎冰，完全消融不生成新冰', () => {
    for (const temp of [1,5]) {
      const {kg, solid, cells, heat, step} = fragmentChannel(temp)
      const total = heat()
      const [p] = step(90)
      expect(heat()).toBeCloseTo(total,7)
      expect(cells.reduce((s,c)=>s+c.kg,0)).toBeCloseTo(kg*5,10)
      expect(cells[1].broken).toBe(false)
      if (temp === 1) {
        expect(p.kg).toBeLessThan(solid)
        expect(p.kg).toBeGreaterThan(0)
        expect(p.position.x + p.radius).toBeLessThanOrEqual(4.5*dx + 1e-8)
        expect(cells.reduce((s,c)=>s+c.iceM*area*ICE_DENSITY,0)).toBeCloseTo(p.kg,10)
      } else {
        expect(p).toBeUndefined()
        expect(cells.every(c=>!c.broken && !c.iceM)).toBe(true)
      }
    }
  })

  it('快速流动无法将碎冰拖过完整冰板、干岸或容器边界', () => {
    for (const kind of ['sheet','dry','wall']) {
      const {cells, faces, step} = fragmentChannel()
      for (const f of faces) f.speed = 38
      if (kind === 'sheet') cells[3].heatJ -= area*ICE_DENSITY*.03*334000
      if (kind === 'dry') cells[3].heatJ = cells[3].kg = 0
      const boundary = dx * (kind === 'wall' ? 4.5 : 2.5)
      for (let i=0;i<30;i++) {
        const [p] = step(1)
        expect(p.position.x+p.radius).toBeLessThanOrEqual(boundary + 1e-8)
        expect(p.position.x-p.radius).toBeGreaterThanOrEqual(-.5*dx-1e-8)
      }
    }
  })

  it('水流与碎冰传递自旋角动量，反向涡流改变旋转方向，纯形变不产生自旋', () => {
    for (const [a,b] of [[3,-3],[-3,3],[3,3]]) {
      const physics = new RAPIER.World(vec3(0,-9.81,0))
      worlds.push(physics)
      const kg = .2*1000*area, ice = ICE_DENSITY*area*.02
      const cells:FrostCell[] = Array.from({length:9},(_,i)=>({
        x:(i%3-1)*dx, z:(Math.floor(i/3)-1)*dx, kg, level:.2, loadN:0, stressPa:0,
        broken:i===4, iceM:0, heatJ:liquidHeat(kg,0)-(i===4 ? ice*334000 : 0),
      }))
      const frost = new Frost(physics,3,3,dx,cells)
      const faces:FrostFace[] = []
      for (const [i,c] of cells.entries()) {
        if (i%3) faces.push({a:cells[i-1],b:c,speed:a*c.z,axis:'x'})
        if (i>=3) faces.push({a:cells[i-3],b:c,speed:b*c.x,axis:'z'})
      }
      frost.prepare()
      const angular = () => faces.reduce((s,f)=>s+kg*f.speed*(f.axis==='x'?f.a.z:-f.a.x),0)
      const initial = angular()
      for (let i=0;i<15;i++) frost.drift(faces,DT)
      const [p] = frost.snapshotFloes()
      expect(p.position.x).toBeCloseTo(0)
      expect(p.position.z).toBeCloseTo(0)
      expect(frost.spinAt(cells[4])).toBe(p.spin)
      expect(frost.spinAt(cells[5])).toBe(0)
      expect(Math.sign(p.spin!)).toBe(Math.sign(a-b))
      expect(Math.sign(p.yaw!)).toBe(Math.sign(a-b))
      expect(angular()+.5*ice*p.radius**2*p.spin!).toBeCloseTo(initial,10)
    }
  })

  it('破口或足够高的水位放行，露出水面的槽沿和低于吃水的浅溢流挡冰', () => {
    for (const [rimM,open,passes] of [[.25,false,false],[.19,false,false],[.15,false,true],[.25,true,true]] as const) {
      const {step,heat,cells,kg,solid} = fragmentChannel(0,open)
      const total = heat(), outside:FloeFrame[] = []
      const left = step(72,{bed:0,rimM,release:(p,v,m,q,f)=>{
        expect(p.x).toBeGreaterThan(4.5*dx)
        expect(v.x).toBeGreaterThan(0)
        expect(m).toBeCloseTo(solid,9)
        expect(q).toBeCloseTo(solid*21000,7)
        outside.push(f)
        return true
      }})
      expect(outside).toHaveLength(Number(passes))
      expect(left).toHaveLength(Number(!passes))
      expect(heat()+(outside[0]?.heatJ ?? 0)).toBeCloseTo(total,7)
      expect(cells.reduce((s,c)=>s+c.kg,0)+(outside[0]?.kg ?? 0)).toBeCloseTo(5*kg,9)
      if (passes) expect(cells.every(c=>!c.iceM && !c.broken)).toBe(true)
    }
  })

  it('外部碎片名额不足时留在原水柱，恢复后仅转交一次', () => {
    const {step,heat,cells,kg,solid} = fragmentChannel(0,true)
    const total = heat()
    let rejected = 0, transferred = 0
    const [held] = step(60,{bed:0,rimM:.25,release:()=>{ rejected++; return false }})
    expect(rejected).toBeGreaterThan(0)
    expect(held.kg).toBeCloseTo(solid,10)
    expect(heat()).toBeCloseTo(total,7)
    expect(cells.reduce((s,c)=>s+c.kg,0)).toBeCloseTo(5*kg,9)
    const left = step(60,{bed:0,rimM:.25,release:(_p,_v,m)=>{ transferred+=m; return true }})
    expect(left).toHaveLength(0)
    expect(transferred).toBeCloseTo(solid,10)
  })

  it('排水后搁浅的冰片停在床面，补水后才重新浮起', () => {
    const {step,cells,kg,solid} = fragmentChannel(0,true)
    const outlet = {bed:.4,rimM:.25,release:()=>true}
    const c = cells[1]
    c.kg = solid
    c.level = .4+solid/(1000*area)
    c.heatJ = 21000*solid
    const [dry] = step(12,outlet)
    expect(dry.velocity.x).toBe(0)
    expect(dry.position.y-dry.thickness*.5).toBeCloseTo(.4,9)
    for (const column of cells) column.level = .6
    c.kg = kg
    c.heatJ += liquidHeat(kg-solid,0)
    const [wet] = step(5,outlet)
    expect(wet.position.y-wet.thickness*.5).toBeGreaterThan(.4)
    expect(wet.velocity.x).toBeGreaterThan(0)
    expect(wet.id).toBe(dry.id)
  })
})
