import { expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { commonsSites } from '../../src/field/commons'
import { chapters,fieldOptions,freeIndex } from '../../src/field/journey'
import { createFieldWorld } from '../../src/world'
import { minus, norm, plus, scale } from '../../src/world/dynamics'
import { fracture, pairHit, wallHit } from '../../src/world/floe-impact'
import { cross, disk, kinetic, momentum, restoring, velocity, type FloePose } from '../../src/world/floe-motion'

function pose():FloePose {
  return {x:0,y:.19,z:0,vx:3,vy:-1,vz:.6,yaw:0,
    omega:vec3(2,-3,7),rotation:{x:Math.sin(.35),y:0,z:0,w:Math.cos(.35)}}
}

it('斜撞和冰片互撞只把损失的动能交给破裂求解，接触点冲量守恒',()=>{
  const a=pose(), b={...pose(),x:.076,y:.193,vx:-2}
  const s=disk(a,.027,.046), t=disk(b,.021,.039)
  const linear=()=>plus(scale(velocity(a),s.kg),scale(velocity(b),t.kg))
  const angular=()=>plus(plus(momentum(s,a.omega),momentum(t,b.omega)),
    plus(cross(a,scale(velocity(a),s.kg)),cross(b,scale(velocity(b),t.kg))))
  const p=linear(), l=angular(), energy=kinetic(a,s)+kinetic(b,t)
  const hit=pairHit(a,s,b,t)!
  expect(hit.work).toBeGreaterThan(0)
  expect(kinetic(a,s)+kinetic(b,t)+hit.work).toBeCloseTo(energy,12)
  expect(norm(minus(p,linear()))).toBeLessThan(1e-12)
  expect(norm(minus(l,angular()))).toBeLessThan(1e-12)
  expect(pairHit(a,s,b,t)).toBeUndefined()
  const before=kinetic(b,t)
  const loss=wallHit(b,t,vec3(1,0,0))
  expect(loss).toBeGreaterThan(0)
  expect(kinetic(b,t)+loss).toBeCloseTo(before,12)
})

it('裂面耗功有阈值，子片继承质量、动量、角动量，分离动能由冲击功支付',()=>{
  const p=pose(), s=disk(p,.027,.046), normal=vec3(1,0,0)
  const cost=2*s.r*s.h*70, work=.2
  const split=(w:number)=>fracture(p,s,.19,normal,w,.1,0,0)
  expect(split(cost-.0001)).toBeUndefined()
  const {a,b,lost}=split(work)!
  const child=disk(a,s.kg*.5,s.r*Math.SQRT1_2)
  const L=(q:FloePose)=>plus(momentum(child,q.omega),cross(minus(q,p),scale(velocity(q),child.kg)))
  const energy=(q:FloePose)=>kinetic(q,child)+restoring(q,child,.19)
  expect(child.h).toBeCloseTo(s.h,12)
  expect(norm(minus(plus(L(a),L(b)),momentum(s,p.omega)))).toBeLessThan(1e-12)
  expect(norm(minus(scale(plus(velocity(a),velocity(b)),child.kg),scale(velocity(p),s.kg)))).toBeLessThan(1e-12)
  expect(lost).toBeGreaterThanOrEqual(cost)
  expect(energy(a)+energy(b)+lost).toBeCloseTo(kinetic(p,s)+restoring(p,s,.19)+work,12)
})

it.each([[.6,0],[1,1]])('偏心落点相同，第二颗球的释放高度 %s m 令浮冰翻滚，二次破裂 %i 次',async(height,breaks)=>{
  const spec={nx:10,nz:10,dx:.1,rimM:.235,depthM:.19,center:vec3(0,0,0),temperatureC:0,
    iceM:Array.from({length:100},(_,i)=>i===55?.003:0)}
  const rock=(x:number,y:number)=>({role:'test',shape:'Stone',position:vec3(x,y,.05),massKg:8,size:.025,verticalGuide:true} as const)
  const w=await createFieldWorld({basins:[spec],obstacles:[],props:[rock(.05,.45),rock(.067,height)]})
  try {
    const origin=vec3(0,1.2,0),p=vec3(.05,.19,.05)
    const host=w.openCast({id:1,ground:true,origin,aim:p,caster:()=>origin})
    const initial=w.frame.basins![0]
    expect(initial.mechanicalJ).toBeCloseTo(190*9.81*.095,5)
    expect(host.call('floe_angular_at',[p])).toEqual(vec3(0,0,0))
    let maxTilt=0, lost=0, peak=0
    for(let i=1;i<=85;i++){
      const b=w.step().basins![0],floes=b.floes!
      expect(b.mechanicalJ).toBeGreaterThan(0)
      expect(b.dissipatedJ!).toBeGreaterThanOrEqual(b.floeDissipationJ!)
      expect(b.floeDissipationJ!).toBeGreaterThanOrEqual(lost)
      lost=b.floeDissipationJ!
      expect(b.cells.reduce((sum,c)=>sum+c.kg,0)+b.pendingKg).toBeCloseTo(190,8)
      expect(host.call('floe_breaks_at',[p])).toBe(BigInt(b.floeBreaks!))
      if(!floes.length)continue
      expect(floes.reduce((sum,q)=>sum+q.kg,0)).toBeCloseTo(b.cells.reduce((sum,c)=>sum+c.iceM*917*.01,0),8)
      for(const q of floes) {
        const {x,y,z,w}=q.rotation!
        expect(Math.hypot(x,y,z,w)).toBeCloseTo(1,10)
        expect(q.heatJ).toBeCloseTo(q.kg*21000,6)
        expect(host.call('floe_angular_at',[q.position])).toEqual(q.angularVelocity)
        maxTilt=Math.max(maxTilt,Math.hypot(x,z))
        peak=Math.max(peak,q.kineticJ!)
      }
    }
    const b=w.frame.basins![0]
    // A single isolated tile first fails by losing freeboard. Only
    // subsequent cracking of the mobile floe increments floeBreaks.
    expect(b.iceBreaks).toBe(0)
    expect(b.floes!.every(q=>q.flooded)).toBe(true)
    expect(b.floeBreaks).toBe(breaks)
    expect(b.floes).toHaveLength(1+breaks)
    expect(new Set(b.floes!.map(q=>q.id)).size).toBe(1+breaks)
    expect(b.floes!.every(q=>q.generation===breaks)).toBe(true)
    expect(maxTilt).toBeGreaterThan(.95)
    expect(peak).toBeGreaterThan(.01)
    expect(lost).toBeGreaterThan(0)
    w.reset()
    expect(w.frame.basins![0].floeBreaks).toBe(0)
    expect(w.frame.basins![0].floeDissipationJ).toBe(0)
  }finally{w.dispose()}
},15000)

it('村庄的试球砸冰入水后仍由地面支承，返还的冲量、浸入功和液阻耗散只计一次',async()=>{
  const w=await createFieldWorld(fieldOptions(chapters[freeIndex]))
  try {
    const origin=vec3(.55,1.65,5.5),aim=commonsSites.drop
    const host=w.openCast({id:1,origin,aim,caster:()=>origin,ground:false})
    for(let i=0;i<120;i++)w.step()
    const ball=w.frame.bodies.find(b=>Math.abs(b.position.x-aim.x)<.001 && Math.abs(b.position.z-aim.z)<.001)!
    host.call('set_open',[aim,true])
    let maxError=0,maxRoll=0
    for(let i=0;i<240;i++){
      const f=w.step(),b=f.basins![0]
      maxError=Math.max(maxError,Math.abs(f.energy!.mechanicalErrorJ))
      for(const q of b.floes!)maxRoll=Math.max(maxRoll,Math.hypot(q.angularVelocity!.x,q.angularVelocity!.z))
      const y=f.bodies.find(p=>p.handle.id===ball.handle.id)!.position.y
      expect(y).toBeGreaterThan(b.center.y+ball.size-.003)
      expect(y).toBeLessThanOrEqual(ball.position.y+.001)
    }
    const b=w.frame.basins![0]
    expect(b.floeBreaks).toBeGreaterThan(0)
    expect(maxRoll).toBeGreaterThan(1)
    expect(b.dissipatedJ!).toBeGreaterThan(b.floeDissipationJ!)
    expect(maxError).toBeLessThan(.1)
  }finally{w.dispose()}
},30000)
