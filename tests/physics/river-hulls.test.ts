import {describe,expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'

function courtyard(shape:'Stone'|'Cube',massKg:number,x=.48){
  return createFieldWorld({outdoors:{radius:6,paving:Array.from({length:144},(_,i)=>i),
    pools:[{x0:-3,x1:3,z0:-3,z1:3,levelM:.87,temperatureC:8}]},
    obstacles:[1,-1].flatMap(d=>[{x:3*d,z:0,halfX:.08,halfZ:3,height:1.5},{x:0,z:3*d,halfX:3,halfZ:.08,height:1.5}]),
    // The existing solid model uses 20 °C as its zero of available heat.
    props:[{role:'test',shape,position:vec3(x,1.8,.45),size:.16,massKg,heatJ:massKg*36000}]})
}

describe('洪水中漂浮的物件',()=>{
  it('水面横跨空气分层，浮木只在露出的那一层呼吸、放烟和交换显热',async()=>{
    const run=async(y:number,t:number,hotAir=false)=>{
      const w=await createFieldWorld({outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),
        pools:[{x0:-2,x1:3,z0:-2,z1:3,levelM:2.01,temperatureC:20}]},obstacles:[],
        props:[{role:'test',shape:'Cube',packing:'slats',size:.14,massKg:2,heatJ:(t-20)*3200,
          position:vec3(.5,y,.5)}]})
      try{
        if(hotAir){
          const origin=vec3(1.7,3,.4),aim=vec3(.8,2.3,.5)
          const host=w.openCast({id:1,origin,aim,ground:false,caster:()=>origin})
          host.call('heat_air',[aim,8192n])
          host.clearCast()
        }
        const f=w.step(),b=f.bodies[0],out=f.outdoors!,m=f.matter!
        expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.00001)
        return {dry:b.airFraction!,t:b.temperatureC!,gasJ:out.airHeatJ!,contact:m.contactJ,
          heat:m.heatingJ,ambient:m.ambientJ,smoke:m.smokeProducedKg,
          wake:b.riverContact,waterKg:out.waterKg,steamKg:out.steamKg!,evap:m.evaporatedKg,
          layers:out.air.find(c=>c.x===.5&&c.z===.5)?.layers}
      }finally{w.dispose()}
    }
    const lit=await run(1.975,410)
    // The 28 cm box starts in the pool. Its own exclusion raises the
    // waterline from the bare depth. Integral of the tent along each
    // axis gives [.035, .93, .035] for this centred footprint. Each
    // column independently solves depth = .175 + .28² * weight * depth.
    let wet=0
    for(const x of [.035,.93,.035])for(const z of [.035,.93,.035]){
      wet+=x*z*.625/(1-.28**2*x*z)
    }
    expect(lit.dry).toBeCloseTo(1-wet,6)
    expect(lit.dry).toBeLessThan(.375)
    expect(lit.wake!.vaporKg).toBeGreaterThan(0)
    expect(lit.steamKg).toBeCloseTo(lit.wake!.vaporKg,11)
    expect(lit.evap).toBeCloseTo(lit.steamKg,11)
    expect(lit.waterKg+lit.steamKg).toBeCloseTo(50250,7)
    expect(lit.layers).toHaveLength(1)
    expect(lit.layers![0].band).toBe(1)
    expect(lit.layers![0].oxygen).toBeLessThan(.2095)
    expect(lit.layers![0].smokeKg).toBe(lit.smoke)
    const full=await run(2.41,20,true),skim=await run(1.975,20,true),sink=await run(1.66,20,true)
    expect(skim.wake!.vaporKg).toBe(0)
    expect(full.wake).toBeUndefined()
    expect(full.t).toBeGreaterThan(skim.t)
    expect(skim.t).toBeGreaterThan(20)
    expect(skim.gasJ).toBeLessThan(skim.heat)
    expect(sink.gasJ).toBe(sink.heat)
    // Upward motion dissipates a little drag heat even on the first
    // step. An air pulse must add exactly zero to a submerged hull.
    const unheated=await run(1.66,20)
    expect(sink.t).toBe(unheated.t)
    expect(sink.t).toBeCloseTo(20,8)
    const warm=await run(2.41,70)
    expect(warm.gasJ).toBeGreaterThan(0)
    expect(warm.contact).toBeCloseTo(warm.gasJ,8)
    expect((70-warm.t)*3200).toBeCloseTo(warm.gasJ+warm.ambient,6)
  })

  it.each(['Cube','Stone'] as const)('同一块铺地上 %s 落水改变水位，真实水量不随之增加',async shape=>{
    const floats=shape==='Cube',mass=floats?5:57
    const w=await courtyard(shape,mass)
    try{
      const a=w.frame.outdoors!,t=w.frame.bodies[0].temperatureC!
      let highest=0,peak=0
      for(let step=0;step<360;step++){
        w.step()
        const r=w.frame.outdoors!,b=w.frame.bodies[0],e=w.frame.energy!
        const volume=r.runoff.reduce((s,c)=>s+c.depthM,0)
        expect(volume-b.displacedM3!).toBeCloseTo(a.waterKg/1000,8)
        expect(r.waterKg).toBeCloseTo(a.waterKg,6)
        expect(b.buoyancyN!).toBeCloseTo(9810*b.displacedM3!,8)
        expect(Math.abs(e.thermalErrorJ)).toBeLessThan(.001)
        highest=Math.max(highest,...r.runoff.map(c=>c.depthM))
        peak=Math.max(peak,Math.abs(e.mechanicalErrorJ))
      }
      expect(highest).toBeGreaterThan(.88)
      expect(peak).toBeLessThan(1.3)
      const b=w.frame.bodies[0]
      expect(b.temperatureC!).toBeLessThan(t)
      expect(w.frame.outdoors!.thermalJ).toBeGreaterThan(a.thermalJ+100)
      if(floats){
        expect(b.position.y).toBeGreaterThan(.94)
        expect(Math.abs(b.buoyancyN!-mass*9.81)).toBeLessThan(2)
        expect(b.airFraction).toBeGreaterThan(.75)
      }else{
        expect(b.position.y).toBeLessThan(.17)
        expect(b.airFraction).toBe(0)
        expect(b.displacedM3).toBeCloseTo(4/3*Math.PI*.16**3,8)
      }
    }finally{w.dispose()}
  })

  it('木箱一侧遇到深水，低水面不承托悬空的另一侧。镜像来水时烟从露出的一侧升起',async()=>{
    const measure=async(side:number)=>{
      const w=await createFieldWorld({obstacles:[],props:[
        {role:'test',shape:'Cube',packing:'slats',massKg:5,size:.16,position:vec3(0,.4,.5),heatJ:5*1600*370},
      ],outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),pools:[-1,1].map(s=>({
        x0:s<0?-3:0,x1:s<0?0:3,z0:-3,z1:3,levelM:s===side?.65:.12,temperatureC:20,
      }))}})
      try{
        const depth=(s:number)=>w.frame.outdoors!.runoff.find(c=>c.x===s*.5&&c.z===.5)!.depthM
        expect(depth(-side)).toBeCloseTo(.12,10)
        expect(depth(side)).toBeGreaterThan(.65)
        const added=w.frame.outdoors!.runoff.reduce((q,c)=>q+c.depthM,0)-w.frame.outdoors!.waterKg/1000
        expect(added).toBeCloseTo(.5*.32**3,10)
        const frame=w.step(),b=frame.bodies[0]
        expect(b.airFraction).toBeCloseTo(.5,8)
        expect(b.burning).toBe(true)
        expect(side*b.velocity.x).toBeLessThan(0)
        const plume=frame.outdoors!.air.filter(c=>c.smoke>0)
        expect(plume).toHaveLength(1)
        expect(plume[0].x).toBe(-side*.5)
        expect(Math.abs(frame.energy!.mechanicalErrorJ)).toBeLessThan(.05)
        return {smoke:plume[0].smoke,velocity:b.velocity.x*side,fuel:b.fuelFraction!}
      }finally{w.dispose()}
    }
    const a=await measure(1),b=await measure(-1)
    expect(a.smoke).toBeCloseTo(b.smoke,12)
    expect(a.velocity).toBeCloseTo(b.velocity,6)
    expect(a.fuel).toBeCloseTo(b.fuel,10)
  })

  it('箱体横跨干湿分界，燃烧和排水共用连续水线，隔墙另一侧不沾水',async()=>{
    for(const wall of [false,true]){
      const world=await createFieldWorld({outdoors:{radius:5,
        pools:[{x0:-2,x1:0,z0:-2,z1:2,levelM:.36,temperatureC:15}]},
        obstacles:wall?[{x:0,z:0,halfX:.024,halfZ:2,height:1}]:[],
        props:[{role:'test',shape:'Cube',position:vec3(wall?.17:.02,.28,.5),size:.11,massKg:3,heatJ:1550000}]})
      try{
        world.step()
        const b=world.frame.bodies[0]
        expect(b.burning).toBe(true)
        if(wall){
          expect(b.airFraction).toBe(1)
          expect(b.displacedM3).toBe(0)
        }else{
          expect(b.airFraction).toBeGreaterThan(.4)
          expect(b.airFraction).toBeLessThan(.72)
          expect(b.displacedM3).toBeGreaterThan(.003)
          expect(Math.abs((1-b.airFraction!)-b.displacedM3!/.22**3)).toBeLessThan(.02)
        }
      }finally{world.dispose()}
    }
  })

  it('并排漂浮时两只箱子共同抬高水位，反转创建顺序不改变浮力和运动',async()=>{
    async function pair(order:number[]){
      const w=await createFieldWorld({obstacles:[],props:order.map(x=>({
        role:'test',shape:'Cube',massKg:12,size:.19,position:vec3(x,.83,.5),
      })),outdoors:{radius:5,paving:Array.from({length:100},(_,i)=>i),
        pools:[{x0:-4,x1:4,z0:-4,z1:4,levelM:.8,temperatureC:20}]}})
      try{
        const history=[]
        const rest=w.frame.outdoors!.mechanicalJ
        for(let i=0;i<90;i++){
          const frame=w.step()
          const [left,right]=[...frame.bodies].sort((a,b)=>a.position.x-b.position.x)
          const volume=frame.outdoors!.runoff.reduce((s,c)=>s+c.depthM,0)
          expect(volume-left.displacedM3!-right.displacedM3!).toBeCloseTo(frame.outdoors!.waterKg/1000,9)
          // Before the first field update no mass has left the column.
          // Read its potential independently of the common hull ledger.
          if(i<3){
            const a=frame.outdoors!
            const flow=a.runoff.reduce((s,c)=>s+500*(c.depthM-(c.displacedM3??0))*(c.vx**2+c.vz**2),0)
            expect(frame.energy!.riverWorkJ).toBeCloseTo(rest-a.mechanicalJ+flow,7)
          }
          if(!i){
            expect(left.buoyancyN).toBeGreaterThan(200)
            expect(left.buoyancyN!).toBeCloseTo(right.buoyancyN!,5)
            expect(left.airFraction!).toBeCloseTo(right.airFraction!,7)
          }
          history.push([left,right].map(b=>({position:b.position,velocity:b.velocity,lift:b.buoyancyN,
            air:b.airFraction,wet:b.displacedM3,temperature:b.temperatureC})))
        }
        return history
      }finally{w.dispose()}
    }
    const a=await pair([.27,.73]),b=await pair([.73,.27])
    expect(b).toEqual(a)
  })

  it('改变的是水的动量，水再把松开的木箱带向相反的两岸',async()=>{
    for(const sign of [1,-1]){
      const w=await courtyard('Cube',5,.5)
      try{
        const origin=vec3(.5,2.4,-1.2),aim=vec3(.5,.87,.5)
        for(let t=0;t<120;t++)w.step()
        const before=w.frame.bodies[0].position.x
        const wand=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
        wand.call('drive_flow',[aim,vec3(sign,0,0),192n])
        expect(w.frame.bodies[0].position.x).toBe(before)
        for(let t=0;t<60;t++)w.step()
        const b=w.frame.bodies[0]
        expect((b.position.x-before)*sign).toBeGreaterThan(.1)
        expect(w.frame.outdoors!.waterKg).toBeCloseTo(31320,5)
      }finally{w.dispose()}
    }
  })
})
