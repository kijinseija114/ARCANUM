import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3, type WaterCell } from '../../src/contracts'
import { spawn } from '../../src/world/arena'
import { Atmosphere } from '../../src/world/atmosphere'
import { Basin } from '../../src/world/basin'
import { basinGeometry } from '../../src/world/basin-spec'
import { AMBER } from '../../src/world/fuel'
import { GroundOil } from '../../src/world/ground-oil'
import { Rooms } from '../../src/world/rooms'
import { PER_OXYGEN_KG } from '../../src/world/smoke'
import { emptyMatter } from '../../src/world/thermal'
import { liquidHeat } from '../../src/world/water-heat'

beforeAll(async()=>{ await RAPIER.init() })
const zero=vec3(0,0,0)
const source={kind:'Entity' as const,id:1,generation:1}
const energy=(kg:number,c:number)=>kg*AMBER.cp*(c-20)

describe('倾出后的琥珀油',()=>{
  it('沿坡面越沿入槽，油膜着火使薄冰局部熔通，冷油对照保持结冰',()=>{
    function channel(temp:number) {
      const physics=new RAPIER.World(vec3(0,-9.81,0))
      const {basins,walls}=basinGeometry([{center:vec3(.3,0,0),nx:6,nz:6,dx:.1,
        depthM:.09,rimM:.11,temperatureC:0,iceM:Array(36).fill(.005)}])
      const elevation=Float32Array.from({length:91**2},(_,i)=>.12-.18*(Math.floor(i/91)-45))
      const rooms=new Rooms(walls,basins), gas=new Atmosphere([],rooms), stats=emptyMatter()
      const b=new Basin(basins[0],physics,rooms)
      const film=new GroundOil({obstacles:walls,props:[],elevation},[b])
      const start=b.cells.reduce((s,c)=>s+c.heatJ,0)
      let slopeFire=false, iceFire=false
      try {
        for(let t=1;t<=150;t++) {
          if (t<=30) expect(film.release(vec3(-.4,.28,.05),vec3(.5,0,0),.008,energy(.008,temp))).toBe(true)
          film.step([],new Map(),gas,walls,stats)
          b.prepare(gas,stats)
          b.advance([],stats,()=>false)
          if (t%15) continue
          const g=film.snapshot(), cells=b.snapshot().cells
          const input=.008*Math.min(t,30)
          slopeFire ||= g.some(p=>p.burning && p.position.x<-.05)
          iceFire ||= cells.some(c=>c.oilBurning && c.iceM>.001)
          const liquid=g.reduce((s,p)=>s+p.kg,0)+cells.reduce((s,c)=>s+(c.oilKg??0),0)
          const heat=g.reduce((s,p)=>s+p.heatJ,0)+cells.reduce((s,c)=>s+c.heatJ+(c.oilHeatJ??0),0)
          expect(liquid+(stats.fuelBurnedKg??0)+(stats.escapedFuelKg??0)).toBeCloseTo(input,10)
          expect(liquid*AMBER.fuel+(stats.escapedFuelJ??0)+stats.chemicalJ).toBeCloseTo(input*AMBER.fuel,5)
          expect(heat+stats.ambientJ).toBeCloseTo(start+energy(input,temp)+stats.chemicalJ,5)
          expect(stats.oxygenUsedKg*PER_OXYGEN_KG).toBeCloseTo(stats.chemicalJ,5)
          if (t===30) expect(g.some(p=>p.position.x>-.16)).toBe(true)
        }
        expect(film.snapshot()).toHaveLength(0)
        expect(b.snapshot().cells.some(c=>c.oilKg!>0)).toBe(true)
        return {min:Math.min(...b.cells.map(c=>c.iceM)),max:Math.max(...b.cells.map(c=>c.iceM)),slopeFire,iceFire}
      } finally { physics.free() }
    }
    const hot=channel(350), cold=channel(20)
    expect(hot.slopeFire && hot.iceFire).toBe(true)
    expect(hot.min).toBe(0)
    expect(hot.max).toBeGreaterThan(.003)
    expect(cold.min).toBeGreaterThan(.0049)
    expect(cold.slopeFire || cold.iceFire).toBe(false)
  })

  it('热石接触使近处油斑起火，只有连续湿面能传火，薄墙阻断两侧接触',()=>{
    const run=(hot:boolean,wall:boolean)=>{
      const physics=new RAPIER.World(vec3(0,-9.81,0))
      try {
        const b=spawn(physics,source,'test','Stone',vec3(-.06,.04,0),undefined,undefined,{size:.04})
        const start=b.heat=hot ? b.thermalMass*800*500 : 0
        const stats=emptyMatter(), film=new GroundOil(undefined,[]), gas=new Atmosphere()
        const barriers=wall ? [{x:0,z:0,halfX:.004,halfZ:.3,height:.1}] : []
        for (const x of [-.06,.06,.4]) film.release(vec3(x,.003,0),zero,.025,0)
        film.step([],new Map([[1,b]]),gas,barriers,stats)
        expect(film.snapshot().map(d=>d.burning)).toEqual([hot,false,false])
        film.step([],new Map(),gas,barriers,stats)
        const g=film.snapshot()
        expect(g.reduce((s,d)=>s+d.heatJ,0)+b.heat+stats.ambientJ).toBeCloseTo(start+stats.chemicalJ,6)
        return g.map(d=>d.burning)
      } finally { physics.free() }
    }
    expect(run(true,false)).toEqual([true,true,false])
    expect(run(true,true)).toEqual([true,false,false])
    expect(run(false,false)).toEqual([false,false,false])
  })

  it('浮在流动水团上并反向拖曳，燃烧热同步给水团和实体，各自保留质量',()=>{
    const physics=new RAPIER.World(vec3(0,-9.81,0))
    try {
      const b=spawn(physics,source,'test','Ice',vec3(0,.01,0))
      b.flowing=true
      b.rigid.setLinvel(vec3(.7,0,0),true)
      const start=b.heat=liquidHeat(b.mass,20)
      const w:WaterCell={source,position:vec3(0,.01,0),velocity:vec3(.7,0,0),radius:.12,
        temperatureC:20,depth:.02,kg:b.mass,heatJ:start}
      const film=new GroundOil(undefined,[]), stats=emptyMatter(), gas=new Atmosphere()
      film.release(vec3(0,.03,0),zero,.025,energy(.025,350))
      for(let i=0;i<8;i++) {
        film.step([w],new Map([[1,b]]),gas,[],stats)
        w.position.x+=w.velocity.x/60
      }
      const [d]=film.snapshot()
      expect(d.floating && d.burning).toBe(true)
      expect(d.position.x).toBeGreaterThan(.035)
      expect(d.position.y-d.depth/2).toBeCloseTo(.02,8)
      expect(d.depth*Math.PI*d.radius**2*AMBER.density).toBeCloseTo(d.kg,10)
      expect(w.velocity.x).toBeLessThan(.7)
      expect(b.rigid.linvel().x).toBeCloseTo(w.velocity.x,5)
      expect(w.temperatureC).toBeGreaterThan(20)
      expect(w.kg).toBe(b.mass)
      expect(w.heatJ).toBeCloseTo(b.heat,7)
      expect(d.heatJ+w.heatJ!+stats.ambientJ).toBeCloseTo(start+energy(.025,350)+stats.chemicalJ,6)
      expect(d.kg+stats.fuelBurnedKg!).toBeCloseTo(.025,10)
    } finally { physics.free() }
  })

  it('缺氧舱内由有限气体消耗氧气，热油不能从室外无限取氧',()=>{
    const gas=new Atmosphere([{center:vec3(0,.5,0),half:vec3(.5,.5,.5),burstPa:5e6}])
    const film=new GroundOil(undefined,[]), stats=emptyMatter()
    const p=vec3(0,.02,0), air=gas.at(p)!
    air.oxygenKg=0
    film.release(p,zero,.015,energy(.015,350),true)
    for(let i=0;i<10;i++) {
      film.step([],new Map(),gas,[],stats)
      gas.react([],stats,[])
    }
    expect(air.fuelVaporKg).toBeGreaterThan(0)
    expect(air.fuelVaporKg+film.snapshot().reduce((s,d)=>s+d.kg,0)).toBeCloseTo(.015,10)
    expect(stats.chemicalJ).toBe(0)
    expect(stats.oxygenUsedKg).toBe(0)
  })

  it('空槽首次接收保留显热。地表已容纳 384 个独立油斑时，拒收的油仍留在供体',()=>{
    const physics=new RAPIER.World(vec3(0,-9.81,0))
    try {
      const {basins,walls}=basinGeometry([{center:zero,nx:2,nz:2,dx:.1,depthM:0,rimM:.04}])
      const b=new Basin(basins[0],physics,new Rooms(walls,basins))
      const film=new GroundOil(undefined,[b]), stats=emptyMatter()
      const heat=energy(.04,90)
      film.release(vec3(-.05,.003,-.05),zero,.04,heat)
      film.step([],new Map(),new Atmosphere(),walls,stats)
      const c=b.cells[0]
      expect(film.snapshot()).toHaveLength(0)
      expect(b.oil.read(c)).toMatchObject({oilKg:.04,oilHeatJ:heat,oilTemperatureC:90})
      for (let i=0;i<384;i++) expect(film.release(vec3(i%20*.1,1,Math.floor(i/20)*.1),zero,.01,0)).toBe(true)
      expect(film.release(vec3(0,3,0),zero,.01,0)).toBe(false)
      b.oil.spill(c,0,1/60,stats,0)
      expect(b.oil.read(c)).toMatchObject({oilKg:.04,oilHeatJ:heat})
      expect(stats.oilSpilledKg??0).toBe(0)
    } finally { physics.free() }
  })
})
