import { describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../../src/contracts/values'
import { Rooms } from '../../src/world/rooms'
import { emptyMatter } from '../../src/world/thermal'
import { ATM } from '../../src/world/atmosphere'
import { createFieldWorld } from '../../src/world'
import { basinGeometry } from '../../src/world/basin-spec'
import type { Box, Panel } from '../../src/world/enclosure'

const still = vec3(0,0,0)
const wall: Box = {part:'wall', x:0,z:0,halfX:1,halfZ:.05,height:1,strengthPa:1e7}
const protect = () => { throw Error('unexpected rupture') }
const fail = (p: Panel) => { p.integrity = 0; p.broken = true }
const cell = [wall, {...wall, z:-1.1},
  ...[-1,1].map(sign => ({...wall, x:1.05*sign,z:-.55,halfX:.05,halfZ:.5})),
  {...wall, part:'roof' as const,z:-.55,halfX:1.1,halfZ:.6,base:1,height:1.1}]

describe('板件两侧分布载荷',()=>{
  it('精确按水、冰面与油膜界面分段，表层移走后重算湿壁载荷',()=>{
    const r=new Rooms([wall]),p=r.panels[0]
    const h=.6,top=.603,water=9810*h*h/2
    for(const d of [.0023,0,.017]) {
      const oilPa=7848*d
      r.step(still,emptyMatter(),protect,()=>0,undefined,point=>point.z<0?
        {bed:0,level:h,oilBase:top,oilM:d,oilPa}:undefined)
      expect(p.loadN).toBeCloseTo(2*(water+oilPa*(top+d*.5)),5)
      expect(p.peakPa).toBeCloseTo(9810*h+oilPa,4)
    }
  })
  it('空气均布载荷按实际接触面积计算，保持显式承压额定值，外挑的檐口不承受室内表压',()=>{
    const r = new Rooms(cell)
    r.step(still,emptyMatter(),protect)
    expect(r.panels.every(p=>p.loadN===0 && p.bendNm===0)).toBe(true)
    for (const c of r.cells) c.dry *= 1 + 1200/ATM
    r.step(still,emptyMatter(),protect)
    const [front,back,left,right,roof] = r.panels
    expect(front.loadN).toBeCloseTo(2400,6)
    expect(back.loadN).toBeCloseTo(-2400,6)
    expect(left.loadN).toBeCloseTo(-1200,6)
    expect(right.loadN).toBeCloseTo(1200,6)
    expect(roof.loadN).toBeCloseTo(2400,6)
    expect(front.stressPa).toBeCloseTo(1200,6)
    expect(front.momentNm).toBeCloseTo(0,6)
    expect(front.bendNm).toBeCloseTo((16/17)*1200*2/8,6)
  })

  it('两室同压时隔墙无载，压差改向时法向力反转，整体旋转保持本地测量值',()=>{
    const yaw = .57, cos = Math.cos(yaw), sin = Math.sin(yaw)
    const turn = (b: Box) => ({...b, yaw, x:b.x*cos+b.z*sin, z:b.z*cos-b.x*sin})
    const r = new Rooms([...cell,{...wall,part:'door' as const,z:-.55,halfX:.05,halfZ:.5}].map(turn))
    const door = r.panels.at(-1)!
    for (const dp of [0,600,-600]) {
      for (const c of r.cells) {
        const {x,z} = c.geometry.center
        c.dry = c.initialAir*(1+(2400+(cos*x-sin*z < 0 ? dp : 0))/ATM)
      }
      r.step(still,emptyMatter(),protect)
      expect(door.loadN).toBeCloseTo(dp,6)
      expect(door.stressPa).toBeCloseTo(Math.abs(dp),6)
      expect(door.peakPa).toBeCloseTo(Math.abs(dp),6)
    }
    door.open = true
    r.connect()
    r.step(still,emptyMatter(),protect)
    expect(door.frame()).toMatchObject({loadN:0,stressPa:0,bendNm:0,momentNm:0,peakPa:0})
  })

  it.each([.005,.37,.729,1])('开放槽水深 %s m，静水合力及压力中心符合三角分布，检查槽壁两面抵消',depth=>{
    const yaw = .63, c = Math.cos(yaw), s = Math.sin(yaw)
    const r = new Rooms([{...wall, yaw}])
    const p = r.panels[0], sample = (point: Vec3) => 9810*Math.max(0, depth-point.y)
    expect(r.cells).toHaveLength(0)
    r.step(still, emptyMatter(),protect, point=>s*point.x+c*point.z < 0 ? sample(point) : 0)
    const force = 2*9810*depth**2/2
    expect(p.loadN/force).toBeCloseTo(1,5)
    expect(.5-p.momentNm/p.loadN).toBeCloseTo(depth/3,6)
    expect(p.peakPa).toBeCloseTo(9810*depth,4)
    if (depth === 1) {
      // x = L(1 - 1/√3) is the section of zero shear.
      expect(p.bendNm).toBeCloseTo((16/17)*2*9810/(9*Math.sqrt(3)),4)
      expect(p.stressPa).toBeCloseTo(8*9810/(9*Math.sqrt(3)),4)
    }
    r.step(still,emptyMatter(),protect,sample)
    expect(p.frame()).toMatchObject({loadN:0,stressPa:0,bendNm:0,momentNm:0,peakPa:0})
  })

  it('气压与水压叠加可使各自单独安全的板破裂，保留触发步记录并在下步卸载',()=>{
    for (const [air,liquid] of [[false,true],[true,false],[true,true]]) {
      const r = new Rooms(cell.map((b,i)=>i ? b : {...b,strengthPa:6000}))
      const p = r.panels[0], stats = emptyMatter()
      if (air) for (const c of r.cells) c.sensible = c.capacity*c.temperature*2000/ATM
      const head = liquid ? (q:Vec3)=> q.z < 0 && q.z > -.2 ? 9810*Math.max(0,1-q.y) : 0 : undefined
      r.step(still,stats,fail,head)
      expect(p.broken).toBe(air && liquid)
      if (!liquid || !air) continue
      const first = p.frame()
      expect(first.peakPa).toBeGreaterThan(11800)
      expect(first.loadN).toBeGreaterThan(13800)
      expect(first.stressPa).toBeGreaterThan(6000)
      r.connect()
      expect(r.cells.every(c=>!c.sealed)).toBe(true)
      r.step(still,stats,protect,head)
      expect(p.frame()).toMatchObject({loadN:0,stressPa:0,bendNm:0,momentNm:0,peakPa:0})
      expect(first.loadN).toBeGreaterThan(13800)
    }
  })

  it('局部正负载荷可组成力偶，合力为零时仍有弯矩',()=>{
    const r = new Rooms([wall]), p = r.panels[0]
    r.step(still,emptyMatter(),protect, q=>q.x*q.z < 0 ? 1000 : 0)
    expect(p.loadN).toBeCloseTo(0,6)
    expect(p.momentNm).toBeCloseTo(1000,6)
    expect(p.bendNm).toBeGreaterThan(0)
    expect(p.stressPa).toBeGreaterThan(0)
  })

  it('同面积同峰值的压力斑块，靠近支座时弯矩低于跨中，只有跨中破裂',()=>{
    const trial = (centre:boolean)=>{
      const r = new Rooms([{...wall,halfX:.5,height:2,strengthPa:1500}])
      r.step(still,emptyMatter(),fail,q=>q.z < 0 && (centre ? Math.abs(q.x)<.125 : q.x<-.25) ? 4000 : 0)
      return r.panels[0]
    }
    const edge = trial(false), centre = trial(true)
    expect(edge.peakPa).toBe(centre.peakPa)
    expect(edge.loadN).toBe(centre.loadN)
    expect(centre.loadN).toBeCloseTo(2000)
    expect(edge.bendNm).toBeLessThan(centre.bendNm)
    expect(centre.stressPa).toBeCloseTo(1750)
    expect([edge.broken,centre.broken]).toEqual([false,true])
  })

  it('同厚度正方形壁跨长翻倍时，只能承受四分之一均布压力，厚度加倍恢复',()=>{
    const r = new Rooms([1,2,2].map((size,i)=>({...wall, strengthPa:undefined, z:3*i,
      halfX:size/2, halfZ:i===2 ? .1 : .05, height:size})))
    const [short,long,thick] = r.panels
    expect(short.rating).toBeCloseTo(4*long.rating)
    expect(thick.rating).toBeCloseTo(short.rating)
    const pressure = long.rating*1.5
    r.step(still,emptyMatter(),fail,q=>Math.round(q.z/3)*3 > q.z ? pressure : 0)
    expect(r.panels.map(p=>p.broken)).toEqual([false,true,false])
  })

  it('端板按水槽各列宽度积分，水仅在第一列，不给两端搭接边分配静压',()=>{
    const spec = {center:vec3(1,.3,2),dx:.08,nx:11,nz:3,depthM:.073,rimM:.12}
    const { walls,basins } = basinGeometry([spec])
    const r = new Rooms(walls,basins), end = r.panels.at(-1)!
    const xmin = spec.center.x - spec.nx*spec.dx/2
    r.step(still,emptyMatter(),protect,q=> q.x >= xmin && q.x < xmin+spec.dx && q.z < end.center.z
      ? 9810*Math.max(0,spec.center.y+spec.depthM-q.y) : 0)
    const force = spec.dx*9810*spec.depthM**2/2
    expect(end.loadN).toBeCloseTo(force,6)
    expect(end.momentNm).toBeCloseTo(force*Math.hypot(5*spec.dx,spec.rimM/2-spec.depthM/3),6)
  })

  it('实际水槽的传感器与物理帧一致，破裂后产生水流并卸载，重置后恢复',async()=>{
    const base = vec3(1,.3,2)
    const spec = {center:base,dx:.08,nx:9,nz:4,depthM:.14,rimM:.2}
    for (const strengthPa of [50000,100]) {
      const world = await createFieldWorld({obstacles:[],props:[],basins:[{...spec,strengthPa}]})
      try {
        const host = world.openCast({id:1,origin:base,aim:base,ground:true,caster:()=>base})
        const first = world.step(), panel = first.panels!.at(-1)!
        expect(Math.abs(panel.loadN!)).toBeCloseTo(spec.nx*spec.dx*9810*spec.depthM**2/2,5)
        expect(host.call('panel_load_at',[panel.center])).toBe(panel.loadN)
        expect(host.call('panel_bend_at',[panel.center])).toBe(panel.bendNm)
        expect(panel.broken).toBe(strengthPa === 100)
        const next = world.step()
        if (panel.broken) {
          expect(next.basins![0].spilledKg).toBeGreaterThan(0)
          expect(next.basins![0].meanLevel).toBeLessThan(base.y+spec.depthM)
          expect(host.call('panel_load_at',[panel.center])).toBe(0)
          expect(host.call('panel_bend_at',[panel.center])).toBe(0)
        } else expect(next.basins![0].spilledKg).toBe(0)
        world.reset()
        expect(world.frame.panels!.every(p=>p.loadN===0 && !p.broken)).toBe(true)
        expect(world.frame.basins![0].spilledKg).toBe(0)
      } finally { world.dispose() }
    }
  })

  it('给水槽加盖，用同一条空气加热术对比干槽和湿槽。气体和液体共用破口',async()=>{
    const roof:Box = {part:'roof',x:0,z:0,halfX:.385,halfZ:.185,base:.2,height:.225,strengthPa:1e7}
    const point = vec3(0,.18,0)
    for (const [depthM,mp] of [[.14,0],[0,2],[.14,2],[0,5],[.14,5]]) {
      const spec = {center:still,dx:.08,nx:9,nz:4,depthM,rimM:.2,strengthPa:1000}
      const world = await createFieldWorld({obstacles:[roof],props:[],basins:[spec]})
      try {
        const host = world.openCast({id:1,origin:point,aim:point,ground:true,caster:()=>point})
        expect(host.call('sealed_at',[point])).toBe(true)
        if (mp) host.call('heat_air',[point,BigInt(mp)])
        const f = world.step(), end = f.panels!.at(-1)!, combined = !!(depthM && mp)
        expect(end.broken).toBe(combined)
        expect(host.call('sealed_at',[point])).toBe(!combined)
        expect(f.matter!.heatingJ).toBe(mp*16)
        expect(f.basins![0].spilledKg > 0).toBe(combined)
        expect(end.stressPa > 1000).toBe(combined)
        if (combined && mp===2) {
          // Heating the initial air gap, rather than heating a fixed empty
          // vessel, raises the gas load to just under the uniform rating.
          expect(f.air![0].volumeM3).toBeCloseTo(.72*.32*.06,8)
          expect(f.air![0].pressurePa-ATM).toBeGreaterThan(900)
          expect(f.air![0].pressurePa-ATM).toBeLessThan(1000)
        }
        // Peak pressure alone would have failed the water-only control.
        if (depthM) expect(end.peakPa).toBeGreaterThan(1000)
        if (combined) {
          const next = world.step()
          expect(next.panels!.at(-1)!.loadN).toBe(0)
          expect(next.air![0].pressurePa).toBeLessThan(f.air![0].pressurePa)
        }
      } finally { world.dispose() }
    }
  })
})
