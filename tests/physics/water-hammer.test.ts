import { describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts/values'
import { createFieldWorld } from '../../src/world'
import { basinGeometry } from '../../src/world/basin-spec'
import { WaterHammer } from '../../src/world/water-hammer'
import { emptyMatter } from '../../src/world/thermal'
import { Rooms } from '../../src/world/rooms'

const center = vec3(0,0,0)
const pipe = {lengthM:8,diameterM:.08,opening:1,speedMps:120}
const spec = {center,nx:12,nz:8,dx:.1,rimM:.5,depthM:.38,strengthPa:5500,pipe}

describe('有限波速管流和阀座载荷',()=>{
  it('没有水或没有流量时不凭空产生水锤，流出量受库存约束',()=>{
    const line = new WaterHammer({...pipe,opening:0},spec)
    for (let i=0;i<120;i++) expect(line.advance(.34,2)).toBe(0)
    expect(line.surgePa).toBe(0)
    line.opening=1
    const mass=line.advance(.34,.00001)
    expect(mass).toBeGreaterThan(0)
    expect(mass).toBeLessThanOrEqual(.00001)
    expect(line.speed*1000*Math.PI*(.08/2)**2/60).toBeCloseTo(mass,9)
    expect(line.advance(.34,0)).toBe(0)
    line.opening=0
    line.advance(.34,0)
    expect(line.surgePa).toBe(0)
    expect(()=>basinGeometry([{...spec,pipe:{...pipe,diameterM:1}}])).toThrow()
    expect(()=>basinGeometry([{...spec,pipe:{...pipe,speedMps:0}}])).toThrow()
  })

  it('阀端压升与 ρaΔu 一致，远端滞后，往返后反射变号并衰减',()=>{
    const line=new WaterHammer(pipe,spec)
    for(let i=0;i<600;i++)line.advance(.34,1)
    const old = line.linePa(8), speed=line.speed
    line.opening=0
    const surge:number[] = []
    for(let i=0;i<10;i++) {
      expect(line.advance(.34,1)).toBe(0)
      surge.push(line.surgePa)
      if(i===0) {
        const ratio = (line.linePa(8)-old)/(1000*pipe.speedMps*speed)
        expect(ratio).toBeCloseTo(1,2)
        expect(line.linePa(4)).toBeLessThan(5000)
      }
      if(i===2) expect(line.linePa(4)).toBeGreaterThan(90000)
    }
    // 2 L / a = 8 frames. The negative reflection returns on frame 9.
    expect(surge[7]).toBeGreaterThan(90000)
    expect(surge[8]).toBeLessThan(-80000)
    for(let i=0;i<600;i++)line.advance(.34,1)
    expect(Math.abs(line.surgePa)).toBeLessThan(surge[0]*.25)
  })

  it('附加力等于管口面积乘瞬态压差，方向、力矩和作用区正确',()=>{
    const {basins,walls}=basinGeometry([spec])
    const r = new Rooms(walls,basins)
    const line=new WaterHammer(pipe,spec)
    for(let i=0;i<180;i++)line.advance(.34,1)
    line.opening=0
    line.advance(.34,1)
    r.step(center,emptyMatter(),()=>{},()=>0,p=>line.pressure(p))
    const force = line.surgePa*Math.PI*(pipe.diameterM/2)**2
    expect(r.panels[1].loadN).toBeCloseTo(force,7)
    expect(r.panels[1].momentNm).toBeCloseTo(force*(spec.rimM-pipe.diameterM)/2,7)
    for (const i of [0,2,3]) expect(r.panels[i].loadN).toBe(0)
  })

  it('同槽同水位和施法时间，瞬关破壁，分步收阀保留结构但多排水',async()=>{
    async function trial(steps:number) {
      const world=await createFieldWorld({obstacles:[],props:[],basins:[spec]})
      const point=vec3(0,.18,0)
      try {
        const host=world.openCast({id:1,origin:point,aim:point,ground:true,caster:()=>point})
        for(let i=0;i<180;i++)world.step()
        const before=world.frame.basins![0].pipe!
        expect(before.speed).toBeGreaterThan(.6)
        let peak=0, failed=-1
        for(let i=0;i<steps+30;i++) {
          if(i<steps) host.call('set_gate',[point,1-(i+1)/steps])
          const frame=world.step()
          const flow=frame.basins![0].pipe!
          expect(host.call('surge_at',[point])).toBe(flow.surgePa)
          peak=Math.max(peak,flow.surgePa)
          if(frame.panels![1].broken && failed<0) failed=i
        }
        const final = world.frame.basins![0].pipe!
        expect(host.call('gate_at',[point])).toBe(0)
        expect(final.speed).toBe(0)
        return {peak,failed,water:final.drainedKg}
      } finally {world.dispose()}
    }
    const fast=await trial(1), slow=await trial(60)
    expect(fast.failed).toBe(1)
    expect(slow.failed).toBe(-1)
    expect(fast.peak).toBeGreaterThan(1.5*slow.peak)
    expect(slow.water).toBeGreaterThan(fast.water)
  },15000)
})
