import {describe,expect,it} from 'vitest'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Earthworks} from '../../src/world/earth'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'
import {copyFieldOptions} from '../../src/world/field'

function valley(release:boolean) {
  const g=new OutdoorGrid(10),m=emptyMatter()
  const field={elevation:new Float32Array(181**2),obstacles:[],props:[],
    outdoors:{radius:10,soil:'loam' as const}}
  // A sloping, V-shaped floodplain or a still lake on an uneven bed.
  for(let i=0;i<g.count;i++)g.bed[i]=release?
    .055*Math.max(0,-g.z[i])+Math.max(0,Math.abs(g.x[i])-1.5)*.65:
    Math.max(0,Math.abs(g.x[i])-3.5,Math.abs(g.z[i])-3.5)*.94+.06*Math.cos(g.x[i])
  const w=new Overland(g),e=new Earthworks(field,g,w)
  for(let i=0;i<g.count;i++){
    const kg=release?(g.z[i]>=-8&&g.z[i]<-4&&Math.abs(g.x[i])<=1.5?1140:0):1000*Math.max(0,.72-g.bed[i])
    if(kg>0)w.receive(g.x[i],g.z[i],kg,liquidHeat(kg,14))
  }
  const start=w.snapshot()
  let peak=0
  for(let tick=0;tick<240;tick++){
    w.advance(1/15,m)
    e.settle(1/15)
    const f=w.snapshot(),p=e.frame
    const residual=1450*p.heights.reduce((a,b)=>a+b,0)+f.sedimentKg+f.sedimentOutKg
    expect(Math.abs(residual)).toBeLessThan(1e-6)
    expect(f.waterKg+f.soilKg+f.waterOutKg).toBeCloseTo(start.waterKg,6)
    expect(Math.abs(f.thermalJ+m.ambientJ-start.thermalJ)).toBeLessThan(.001)
    expect(Math.min(...w.kg,...w.sediment)).toBeGreaterThanOrEqual(-1e-10)
    peak=Math.max(peak,...f.runoff.map(c=>Math.hypot(c.vx,c.vz)))
  }
  return {g,w,peak,start,end:w.snapshot(),soil:e.frame}
}

describe('汇水、冲刷与淤积',()=>{
  it('静水压随地形变化，湖面保持水平且不做侵蚀功',()=>{
    const {peak,end,soil}=valley(false)
    expect(end.waterKg).toBeGreaterThan(45000)
    expect(peak).toBeLessThan(1e-8)
    expect(soil.movedKg).toBe(0)
    expect(end.sedimentKg+end.sedimentOutKg).toBe(0)
  })
  it('一股水下坡，冲刷、悬沙、淤积和出流在每步闭合',()=>{
    const {peak,end,soil,start}=valley(true)
    expect(peak).toBeGreaterThan(1.5)
    expect(soil.erodedKg).toBeGreaterThan(20)
    expect(soil.depositedKg).toBeGreaterThan(1)
    expect(end.sedimentOutKg).toBeGreaterThan(1)
    expect(Math.min(...soil.heights)).toBeLessThan(-.01)
    expect(Math.max(...soil.heights)).toBeGreaterThan(0)
    expect(end.mechanicalJ+soil.mechanicalJ).toBeLessThan(start.mechanicalJ)
    expect(soil.erodedKg!-soil.depositedKg!).toBeCloseTo(end.sedimentKg+end.sedimentOutKg,6)
  })
  it('拒绝重叠、错位、越界的蓄水与铺面',()=>{
    const p={x0:-1,z0:0,x1:2,z1:1,levelM:1,temperatureC:18}
    const field=(pools:typeof p[],paving:number[]=[])=>copyFieldOptions({props:[],obstacles:[],outdoors:{radius:6,pools,paving}})
    expect(()=>field([p,{...p,x0:1}])).toThrow()
    expect(()=>field([{...p,x0:.5}])).toThrow()
    expect(()=>field([p],[144])).toThrow()
    expect(()=>field([p],[143])).not.toThrow()
  })
})
